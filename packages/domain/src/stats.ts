import {
  Match,
  MatchEvent,
  PlayerId,
  MatchId,
  MatchEventType,
  StatsEvent,
  StatsVote,
  Player,
} from "./types";
import { compareIds, getEligibleMatchResult, getSetWins, sortChronologically, toMicros } from "./matches";
import { isMatchFinished } from "./season-lifecycle";
import { FUN_AWARD_CONFIGS, type FunAwardConfig } from "./events";
import { message, messageKeyOf, type Message } from "./message";

export interface PlayerStats {
  playerId: PlayerId;
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  currentStreak: number;
  bestStreak: number;
}

// ---------- Which matches count ----------

/**
 * The matches stats count: finished ones, as in seasons, Elo, Wrapped and
 * rivalries. Stats, player pages, Inicio, the player card image and the MCP
 * tools all start from these, and take events and votes from them with
 * filterEventsToMatches, so a match still scored live changes none of their
 * figures (MAR-558). The functions below count whatever they are given.
 */
export function getCountedMatches<M extends Pick<Match, "finishedAt">>(matches: readonly M[]): M[] {
  return matches.filter(isMatchFinished);
}

// ---------- Time ranges ----------

/**
 * Periods of the player card image: all time, or the last 90 or 30 days. Only
 * links shared before MAR-520 still ask for 90 or 30 days.
 */
export const TIME_RANGES = ["all", "90d", "30d"] as const;
export type TimeRange = (typeof TIME_RANGES)[number];

const DAY_MS = 86_400_000;
const TIME_RANGE_DAYS: Record<Exclude<TimeRange, "all">, number> = { "90d": 90, "30d": 30 };

/** The earliest time a range includes, in milliseconds; null for all time. */
export function getTimeRangeCutoff(range: TimeRange, now = Date.now()): number | null {
  return range === "all" ? null : now - TIME_RANGE_DAYS[range] * DAY_MS;
}

/** Matches played at or after the cutoff; all of them without one. */
export function filterMatchesFrom<M extends Pick<Match, "date">>(matches: M[], cutoffMs: number | null): M[] {
  return cutoffMs == null ? matches : matches.filter((m) => new Date(m.date).getTime() >= cutoffMs);
}

/** Events (or votes) of the given matches only, e.g. those of a time range. */
export function filterEventsToMatches<E extends Pick<StatsEvent, "matchId">>(
  events: E[],
  matches: Pick<Match, "id">[],
): E[] {
  const ids = new Set(matches.map((m) => m.id));
  return events.filter((e) => ids.has(e.matchId));
}

/**
 * Stats → General's «Resultados»: each listed player's record over the given
 * matches, most matches played first. Not a ranking: the «Nivel Elo» table
 * is the group's one ranking, so ties keep the given player order (by name
 * in the apps' and MCP's reads).
 */
export function getGroupResults(playerIds: PlayerId[], matches: Match[]): PlayerStats[] {
  return playerIds
    .map((id) => calculatePlayerStats(id, matches))
    .filter((s) => s.matches > 0)
    .sort((a, b) => b.matches - a.matches);
}

function didPlayerWin(match: Match, playerId: PlayerId): boolean | null {
  const inTeam1 = match.team1.includes(playerId);
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  if (team1Wins === team2Wins) return null;
  return inTeam1 ? team1Wins > team2Wins : team2Wins > team1Wins;
}

export function calculatePlayerStats(
  playerId: PlayerId,
  matches: Match[]
): PlayerStats {
  const playerMatches = matches
    .filter((m) => m.team1.includes(playerId) || m.team2.includes(playerId))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let wins = 0;
  let losses = 0;
  let currentStreak = 0;
  let bestStreak = 0;

  for (const match of playerMatches) {
    const won = didPlayerWin(match, playerId);
    if (won === true) {
      wins++;
      currentStreak = currentStreak > 0 ? currentStreak + 1 : 1;
    } else if (won === false) {
      losses++;
      currentStreak = currentStreak < 0 ? currentStreak - 1 : -1;
    }
    if (currentStreak > bestStreak) bestStreak = currentStreak;
  }

  return {
    playerId,
    matches: playerMatches.length,
    wins,
    losses,
    winRate: playerMatches.length > 0 ? wins / playerMatches.length : 0,
    currentStreak,
    bestStreak,
  };
}

export interface PartnerStats {
  partnerId: PlayerId;
  matches: number;
  wins: number;
  winRate: number;
}

export function getPartnerStats(
  playerId: PlayerId,
  matches: Match[]
): PartnerStats[] {
  const partnerMap = new Map<PlayerId, { matches: number; wins: number }>();

  for (const match of matches) {
    const inTeam1 = match.team1.includes(playerId);
    const inTeam2 = match.team2.includes(playerId);
    if (!inTeam1 && !inTeam2) continue;

    const team = inTeam1 ? match.team1 : match.team2;
    const partnerId = team.find((id) => id !== playerId);
    if (!partnerId) continue;

    const won = didPlayerWin(match, playerId);
    const existing = partnerMap.get(partnerId) ?? { matches: 0, wins: 0 };
    existing.matches++;
    if (won) existing.wins++;
    partnerMap.set(partnerId, existing);
  }

  return [...partnerMap.entries()]
    .map(([partnerId, data]) => ({
      partnerId,
      ...data,
      winRate: data.matches > 0 ? data.wins / data.matches : 0,
    }))
    .sort((a, b) => b.matches - a.matches);
}

export const MIN_MATCHES_FOR_RATE = 3;

export interface EventLeaderboardEntry {
  playerId: PlayerId;
  count: number;
  matchesPlayed: number;
  perMatch: number;
  eligible: boolean;
}

export interface EventLeaderboard {
  type: MatchEventType;
  totalCount: number;
  entries: EventLeaderboardEntry[];
}

export function getEventLeaderboards(
  events: StatsEvent[],
  matches: Match[],
): EventLeaderboard[] {
  const matchCountByPlayer = new Map<PlayerId, number>();
  for (const match of matches) {
    for (const id of match.team1) {
      matchCountByPlayer.set(id, (matchCountByPlayer.get(id) ?? 0) + 1);
    }
    for (const id of match.team2) {
      matchCountByPlayer.set(id, (matchCountByPlayer.get(id) ?? 0) + 1);
    }
  }

  const byType = new Map<MatchEventType, Map<PlayerId, number>>();
  const totals = new Map<MatchEventType, number>();

  for (const event of events) {
    const typeMap = byType.get(event.type) ?? new Map<PlayerId, number>();
    typeMap.set(event.playerId, (typeMap.get(event.playerId) ?? 0) + 1);
    byType.set(event.type, typeMap);
    totals.set(event.type, (totals.get(event.type) ?? 0) + 1);
  }

  return [...byType.entries()]
    .map(([type, playerCounts]) => {
      const entries: EventLeaderboardEntry[] = [...playerCounts.entries()]
        .map(([playerId, count]) => {
          const matchesPlayed = matchCountByPlayer.get(playerId) ?? 0;
          const perMatch = matchesPlayed > 0 ? count / matchesPlayed : 0;
          const eligible = matchesPlayed >= MIN_MATCHES_FOR_RATE;
          return { playerId, count, matchesPlayed, perMatch, eligible };
        })
        .sort((a, b) => {
          if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
          if (b.perMatch !== a.perMatch) return b.perMatch - a.perMatch;
          return b.count - a.count;
        });
      return {
        type,
        totalCount: totals.get(type) ?? 0,
        entries,
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount);
}

export interface EventRecord {
  type: MatchEventType;
  playerId: PlayerId;
  count: number;
  matchId: MatchId;
  date: string | Date;
}

export function getEventRecords(
  events: StatsEvent[],
  matches: Match[],
): Map<MatchEventType, EventRecord> {
  const matchById = new Map<MatchId, Match>();
  for (const m of matches) matchById.set(m.id, m);

  const tally = new Map<string, number>();
  for (const e of events) {
    const key = `${e.matchId} ${e.playerId} ${e.type}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }

  const best = new Map<MatchEventType, EventRecord>();
  for (const [key, count] of tally) {
    const [matchId, playerId, type] = key.split(" ") as [
      MatchId,
      PlayerId,
      MatchEventType,
    ];
    const match = matchById.get(matchId);
    if (!match) continue;
    const current = best.get(type);
    if (!current || count > current.count) {
      best.set(type, { type, playerId, count, matchId, date: match.date });
    }
  }

  return best;
}

// ---------- Pair stats ----------

export interface PairStats {
  player1Id: PlayerId;
  player2Id: PlayerId;
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  currentStreak: number;
}

/** The same key for a pair whatever the order of its players. */
export function canonicalPairKey(a: PlayerId, b: PlayerId): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function canonicalPairIds(a: PlayerId, b: PlayerId): [PlayerId, PlayerId] {
  return a < b ? [a, b] : [b, a];
}

export function getPairStats(matches: Match[]): PairStats[] {
  const pairMap = new Map<
    string,
    { p1: PlayerId; p2: PlayerId; wins: number; losses: number; results: boolean[] }
  >();

  const sorted = [...matches].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  for (const match of sorted) {
    if (match.team1.length !== 2 || match.team2.length !== 2) continue;
    const { team1Wins, team2Wins } = getSetWins(match.sets);
    if (team1Wins === team2Wins) continue;

    const team1Won = team1Wins > team2Wins;

    for (const team of [match.team1, match.team2] as PlayerId[][]) {
      const [p1, p2] = canonicalPairIds(team[0], team[1]);
      const key = canonicalPairKey(p1, p2);
      const existing = pairMap.get(key) ?? { p1, p2, wins: 0, losses: 0, results: [] };
      const won = team === match.team1 ? team1Won : !team1Won;
      if (won) existing.wins++;
      else existing.losses++;
      existing.results.push(won);
      pairMap.set(key, existing);
    }
  }

  return [...pairMap.values()]
    .map(({ p1, p2, wins, losses, results }) => {
      let streak = 0;
      for (let i = results.length - 1; i >= 0; i--) {
        if (i === results.length - 1) {
          streak = results[i] ? 1 : -1;
        } else if (results[i] === results[results.length - 1]) {
          streak += streak > 0 ? 1 : -1;
        } else {
          break;
        }
      }
      const total = wins + losses;
      return {
        player1Id: p1,
        player2Id: p2,
        matches: total,
        wins,
        losses,
        winRate: total > 0 ? wins / total : 0,
        currentStreak: streak,
      };
    })
    .sort((a, b) => b.matches - a.matches || b.winRate - a.winRate);
}

export type PairOrder = "matches" | "winRate";

/**
 * Pairs by matches played (then win rate), or by win rate (then matches) among
 * pairs with at least MIN_MATCHES_FOR_RATE, so a 1–0 pair doesn't top the list.
 */
export function sortPairStats(pairs: PairStats[], by: PairOrder): PairStats[] {
  if (by === "matches") {
    return [...pairs].sort((a, b) => b.matches - a.matches || b.winRate - a.winRate);
  }
  return pairs
    .filter((p) => p.matches >= MIN_MATCHES_FOR_RATE)
    .sort((a, b) => b.winRate - a.winRate || b.matches - a.matches);
}

// ---------- Player versus player ----------

export interface PlayerVersusStats {
  /** Decided matches the two played on opposite teams. */
  matches: number;
  player1Wins: number;
  player2Wins: number;
}

/** Two players against each other, whoever their partners were. */
export function getPlayerVersusStats(
  player1Id: PlayerId,
  player2Id: PlayerId,
  matches: Match[],
): PlayerVersusStats {
  let player1Wins = 0;
  let player2Wins = 0;
  for (const match of matches) {
    const opposite =
      (match.team1.includes(player1Id) && match.team2.includes(player2Id)) ||
      (match.team2.includes(player1Id) && match.team1.includes(player2Id));
    if (!opposite) continue;
    const won = didPlayerWin(match, player1Id);
    if (won === true) player1Wins++;
    else if (won === false) player2Wins++;
  }
  return { matches: player1Wins + player2Wins, player1Wins, player2Wins };
}

// ---------- Rivalries (MAR-482) ----------

/** One rival of a player: someone they faced, with the player's record against them. */
export interface PlayerRivalry {
  rivalId: PlayerId;
  /** Decided, finished matches on opposite teams (getPlayerVersusStats). */
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
}

/**
 * Everyone a player faced in finished matches with a winner, with the
 * player's record against them as getPlayerVersusStats counts it. Deleted
 * players (missing from `players`) are left out. Most matches first, then the
 * most recent, then by name and id, whatever order the matches come in.
 */
export function getPlayerRivalries(
  playerId: PlayerId,
  matches: readonly Match[],
  players: readonly Pick<Player, "id" | "name">[],
): PlayerRivalry[] {
  const names = new Map(players.map((player) => [player.id, player.name]));
  const decided = matches.filter((match) => {
    const result = getEligibleMatchResult(match);
    return result === "team1" || result === "team2";
  });
  const lastPlayed = new Map<PlayerId, number>();
  for (const match of decided) {
    const rivals = match.team1.includes(playerId) ? match.team2 : match.team2.includes(playerId) ? match.team1 : [];
    for (const rival of rivals) {
      if (!names.has(rival)) continue;
      lastPlayed.set(rival, Math.max(lastPlayed.get(rival) ?? 0, toMicros(match.date)));
    }
  }
  return [...lastPlayed.keys()]
    .map((rivalId) => {
      const versus = getPlayerVersusStats(playerId, rivalId, decided);
      return { rivalId, matches: versus.matches, wins: versus.player1Wins, losses: versus.player2Wins, winRate: versus.player1Wins / versus.matches };
    })
    .sort(
      (a, b) =>
        b.matches - a.matches ||
        lastPlayed.get(b.rivalId)! - lastPlayed.get(a.rivalId)! ||
        compareIds(names.get(a.rivalId)!, names.get(b.rivalId)!) ||
        compareIds(a.rivalId, b.rivalId),
    );
}

/**
 * The matches behind a player's record against a rival (getPlayerRivalries):
 * finished, with a winner, the two on opposite teams. Newest first.
 */
export function getPlayerVersusMatches(playerId: PlayerId, rivalId: PlayerId, matches: readonly Match[]): Match[] {
  return matches
    .filter((match) => {
      const result = getEligibleMatchResult(match);
      if (result !== "team1" && result !== "team2") return false;
      return (
        (match.team1.includes(playerId) && match.team2.includes(rivalId)) ||
        (match.team2.includes(playerId) && match.team1.includes(rivalId))
      );
    })
    .sort((a, b) => toMicros(b.date) - toMicros(a.date) || compareIds(b.id, a.id));
}

export interface NamedRivalries {
  /** «A quién dominas»: more wins than losses, the highest win rate. */
  dominates: PlayerRivalry | null;
  /** «Tu bestia negra»: more losses than wins, the lowest win rate. */
  nemesis: PlayerRivalry | null;
}

/**
 * The player's named rivals among those with at least `minMatches` matches
 * against them. Ties in win rate go to more matches, then the most recent,
 * then the name (getPlayerRivalries' order).
 */
export function namedRivalries(
  playerId: PlayerId,
  matches: readonly Match[],
  players: readonly Pick<Player, "id" | "name">[],
  minMatches = MIN_MATCHES_FOR_RATE,
): NamedRivalries {
  return pickNamedRivalries(getPlayerRivalries(playerId, matches, players).filter((r) => r.matches >= minMatches));
}

/** Dominated and nemesis among rivals in getPlayerRivalries' order, which breaks ties: sort is stable. */
function pickNamedRivalries(rivals: PlayerRivalry[]): NamedRivalries {
  return {
    dominates: rivals.filter((r) => r.wins > r.losses).sort((a, b) => b.winRate - a.winRate)[0] ?? null,
    nemesis: rivals.filter((r) => r.losses > r.wins).sort((a, b) => a.winRate - b.winRate)[0] ?? null,
  };
}

/**
 * What a match did to a player's named rivalries. Won: `revenge` (beat the
 * nemesis), `now_dominates` (a new dominated rival), `dominance_confirmed`
 * (beat the dominated rival again). Lost: `new_nemesis`, `still_nemesis`
 * (lost to the nemesis again), `dominance_lost` (the dominated rival no
 * longer is).
 */
export type RivalryMomentCode =
  | "revenge"
  | "now_dominates"
  | "dominance_confirmed"
  | "new_nemesis"
  | "still_nemesis"
  | "dominance_lost";

export interface RivalryMoment {
  playerId: PlayerId;
  code: RivalryMomentCode;
  rivalId: PlayerId;
  /** The player's record against the rival including this match. */
  matches: number;
  wins: number;
  losses: number;
}

/**
 * Each named player's rivalry moment in `match`, in team order: their named
 * rivalries over the matches played before it, compared with those including
 * it. Matches played after it don't count, and `match` replaces any copy of
 * it in `matches`, so a corrected result is read as given. None for a match
 * that is live, drawn or not eligible.
 */
export function rivalryMomentForMatch(
  match: Match,
  matches: readonly Match[],
  players: readonly Pick<Player, "id" | "name">[],
): RivalryMoment[] {
  const result = getEligibleMatchResult(match);
  if (result !== "team1" && result !== "team2") return [];
  const ordered = sortChronologically([
    ...matches.filter((m) => m.id !== match.id && getEligibleMatchResult(m) !== null),
    match,
  ]);
  const before = ordered.slice(0, ordered.indexOf(match));
  const after = [...before, match];
  const named = new Set(players.map((player) => player.id));

  const moments: RivalryMoment[] = [];
  for (const playerId of [...match.team1, ...match.team2]) {
    if (!named.has(playerId)) continue;
    const won = (result === "team1") === match.team1.includes(playerId);
    const opponents = match.team1.includes(playerId) ? match.team2 : match.team1;
    const was = namedRivalries(playerId, before, players);
    const now = namedRivalries(playerId, after, players);
    const faced = (rival: PlayerRivalry | null) => rival !== null && opponents.includes(rival.rivalId);
    const same = (a: PlayerRivalry | null, b: PlayerRivalry | null) => a?.rivalId === b?.rivalId;

    let moment: [RivalryMomentCode, PlayerId] | null = null;
    if (won) {
      if (faced(was.nemesis)) moment = ["revenge", was.nemesis!.rivalId];
      else if (faced(now.dominates) && !same(was.dominates, now.dominates)) moment = ["now_dominates", now.dominates!.rivalId];
      else if (faced(was.dominates)) moment = ["dominance_confirmed", was.dominates!.rivalId];
    } else {
      if (faced(now.nemesis) && !same(was.nemesis, now.nemesis)) moment = ["new_nemesis", now.nemesis!.rivalId];
      else if (faced(was.nemesis)) moment = ["still_nemesis", was.nemesis!.rivalId];
      else if (faced(was.dominates) && !same(was.dominates, now.dominates)) moment = ["dominance_lost", was.dominates!.rivalId];
    }
    if (!moment) continue;
    const [code, rivalId] = moment;
    const versus = getPlayerVersusStats(playerId, rivalId, after);
    moments.push({ playerId, code, rivalId, matches: versus.matches, wins: versus.player1Wins, losses: versus.player2Wins });
  }
  return moments;
}

/** Each moment's emoji, before its line. */
export const RIVALRY_MOMENT_EMOJI: Record<RivalryMomentCode, string> = {
  revenge: "🔥",
  new_nemesis: "😈",
  still_nemesis: "😈",
  now_dominates: "👑",
  dominance_confirmed: "👑",
  dominance_lost: "🔄",
};

/** How much each moment changes, the biggest first: what a match shows when it has several. */
const RIVALRY_MOMENT_ORDER: readonly RivalryMomentCode[] = [
  "revenge",
  "new_nemesis",
  "now_dominates",
  "dominance_lost",
  "still_nemesis",
  "dominance_confirmed",
];

/**
 * The rivalry moments a match shows (MAR-485): at most `limit`, one per pair
 * of players. The viewer's own moments come first, then those where they are
 * the rival; then the biggest change (RIVALRY_MOMENT_ORDER), then team order.
 */
export function pickRivalryMoments(
  moments: readonly RivalryMoment[],
  viewerPlayerId: PlayerId | null,
  limit: number,
): RivalryMoment[] {
  const role = (moment: RivalryMoment) =>
    viewerPlayerId === null ? 2 : moment.playerId === viewerPlayerId ? 0 : moment.rivalId === viewerPlayerId ? 1 : 2;
  const pairs = new Set<string>();
  return moments
    .map((moment, index) => ({ moment, index }))
    .sort(
      (a, b) =>
        role(a.moment) - role(b.moment) ||
        RIVALRY_MOMENT_ORDER.indexOf(a.moment.code) - RIVALRY_MOMENT_ORDER.indexOf(b.moment.code) ||
        a.index - b.index,
    )
    .map(({ moment }) => moment)
    .filter((moment) => {
      const pair = [moment.playerId, moment.rivalId].sort().join("|");
      if (pairs.has(pair)) return false;
      pairs.add(pair);
      return true;
    })
    .slice(0, limit);
}

/**
 * A rivalry moment as a line: «¡Venganza! Ana por fin le gana a Eva…». Said
 * to the viewer when they are the moment's player or rival, about both of
 * them otherwise; with no viewer (an image for others), always about both.
 */
export function rivalryLine(
  moment: RivalryMoment,
  viewerPlayerId: PlayerId | null,
  name: (id: PlayerId) => string,
): Message {
  const to = moment.playerId === viewerPlayerId ? "toPlayer" : moment.rivalId === viewerPlayerId ? "toRival" : "them";
  return message(`matches.rivalry.${messageKeyOf(moment.code)}.${to}`, {
    player: name(moment.playerId),
    rival: name(moment.rivalId),
  });
}

// ---------- Head-to-head stats ----------

export interface HeadToHeadStats {
  pair1: [PlayerId, PlayerId];
  pair2: [PlayerId, PlayerId];
  matches: number;
  pair1Wins: number;
  pair2Wins: number;
}

export function getHeadToHeadStats(matches: Match[]): HeadToHeadStats[] {
  const h2hMap = new Map<
    string,
    { pair1: [PlayerId, PlayerId]; pair2: [PlayerId, PlayerId]; pair1Wins: number; pair2Wins: number }
  >();

  for (const match of matches) {
    if (match.team1.length !== 2 || match.team2.length !== 2) continue;
    const { team1Wins, team2Wins } = getSetWins(match.sets);
    if (team1Wins === team2Wins) continue;

    const pairA = canonicalPairIds(match.team1[0], match.team1[1]);
    const pairB = canonicalPairIds(match.team2[0], match.team2[1]);
    const keyA = canonicalPairKey(...pairA);
    const keyB = canonicalPairKey(...pairB);
    // Canonical matchup key: alphabetically first pair comes first
    const [firstKey, secondKey] = keyA < keyB ? [keyA, keyB] : [keyB, keyA];
    const [firstPair, secondPair] = keyA < keyB ? [pairA, pairB] : [pairB, pairA];
    const matchupKey = `${firstKey}|${secondKey}`;

    const existing = h2hMap.get(matchupKey) ?? {
      pair1: firstPair,
      pair2: secondPair,
      pair1Wins: 0,
      pair2Wins: 0,
    };

    const team1Won = team1Wins > team2Wins;
    const winningPairKey = team1Won
      ? canonicalPairKey(match.team1[0], match.team1[1])
      : canonicalPairKey(match.team2[0], match.team2[1]);

    if (winningPairKey === firstKey) existing.pair1Wins++;
    else existing.pair2Wins++;

    h2hMap.set(matchupKey, existing);
  }

  return [...h2hMap.values()]
    .map((h) => ({ ...h, matches: h.pair1Wins + h.pair2Wins }))
    .sort((a, b) => b.matches - a.matches);
}

export interface PairRivalry {
  opponents: [PlayerId, PlayerId];
  matches: number;
  /** Won by the pair asked about. */
  wins: number;
  losses: number;
}

/** One pair's pair-against-pair rivalries, from its side, most played first. */
export function getPairRivalries(
  player1Id: PlayerId,
  player2Id: PlayerId,
  matches: Match[],
): PairRivalry[] {
  const key = canonicalPairKey(player1Id, player2Id);
  return getHeadToHeadStats(matches).flatMap((h) => {
    const isPair1 = canonicalPairKey(...h.pair1) === key;
    if (!isPair1 && canonicalPairKey(...h.pair2) !== key) return [];
    return [{
      opponents: isPair1 ? h.pair2 : h.pair1,
      matches: h.matches,
      wins: isPair1 ? h.pair1Wins : h.pair2Wins,
      losses: isPair1 ? h.pair2Wins : h.pair1Wins,
    }];
  });
}

// ---------- Recent form ----------

export function getRecentForm(
  playerId: PlayerId,
  matches: Match[],
  lastN = 5
): ("W" | "L")[] {
  return matches
    .filter((m) => m.team1.includes(playerId) || m.team2.includes(playerId))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, lastN)
    .filter((m) => didPlayerWin(m, playerId) !== null)
    .map((m) => {
      const won = didPlayerWin(m, playerId);
      return won ? "W" : "L";
    })
    .reverse();
}

// ---------- MVP rankings ----------

export function getMvpRankings(
  votes: StatsVote[]
): { playerId: PlayerId; count: number }[] {
  const counts = new Map<PlayerId, number>();
  for (const vote of votes) {
    if (vote.voteType !== "mvp") continue;
    counts.set(vote.votedForPlayerId, (counts.get(vote.votedForPlayerId) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([playerId, count]) => ({ playerId, count }))
    .sort((a, b) => b.count - a.count);
}

// ---------- Fun awards ----------

export interface FunAwardResult extends FunAwardConfig {
  leaders: { playerId: PlayerId; count: number }[];
}

export function computeFunAwards(
  events: MatchEvent[],
  awards: FunAwardConfig[],
): FunAwardResult[] {
  // Group events by matchId+playerId → count of each event type
  const byMatchPlayer = new Map<string, Map<MatchEventType, number>>();
  for (const e of events) {
    const key = `${e.matchId}:${e.playerId}`;
    const counts = byMatchPlayer.get(key) ?? new Map<MatchEventType, number>();
    counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    byMatchPlayer.set(key, counts);
  }

  return awards.map((award) => {
    // How many times each event type is required for this award
    const required = new Map<MatchEventType, number>();
    for (const t of award.events) {
      required.set(t, (required.get(t) ?? 0) + 1);
    }

    const playerCounts = new Map<PlayerId, number>();
    for (const [key, typeCounts] of byMatchPlayer) {
      let qualifies = true;
      for (const [type, minCount] of required) {
        if ((typeCounts.get(type) ?? 0) < minCount) {
          qualifies = false;
          break;
        }
      }
      if (qualifies) {
        const playerId = key.split(":")[1];
        playerCounts.set(playerId, (playerCounts.get(playerId) ?? 0) + 1);
      }
    }

    const leaders = [...playerCounts.entries()]
      .map(([playerId, count]) => ({ playerId, count }))
      .sort((a, b) => b.count - a.count);
    return { ...award, leaders };
  });
}

/**
 * The combos someone pulled off, most done first: by the top player's count,
 * then by how many times the whole group did it. A tie keeps the catalog order.
 */
export function rankUnlockedCombos(awards: readonly FunAwardResult[]): FunAwardResult[] {
  const total = (award: FunAwardResult) => award.leaders.reduce((sum, leader) => sum + leader.count, 0);
  return awards
    .filter((award) => award.leaders.length > 0)
    .sort((a, b) => b.leaders[0].count - a.leaders[0].count || total(b) - total(a));
}

// ---------- Combos of one match ----------

/** One combo a player pulled off in a match. A match counts each combo once per player. */
export interface MatchCombo {
  award: FunAwardConfig;
  playerId: PlayerId;
}

/**
 * The combos in one match's events, in the order of `awards` and then of the
 * players' first event. The same rule as computeFunAwards, for one match.
 */
export function getMatchCombos(
  events: readonly { playerId: PlayerId; type: string }[],
  awards: readonly FunAwardConfig[] = FUN_AWARD_CONFIGS,
): MatchCombo[] {
  const byPlayer = new Map<PlayerId, Map<string, number>>();
  for (const event of events) {
    const counts = byPlayer.get(event.playerId) ?? new Map<string, number>();
    counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
    byPlayer.set(event.playerId, counts);
  }
  return awards.flatMap((award) => {
    const required = new Map<string, number>();
    for (const type of award.events) required.set(type, (required.get(type) ?? 0) + 1);
    return [...byPlayer]
      .filter(([, counts]) => [...required].every(([type, need]) => (counts.get(type) ?? 0) >= need))
      .map(([playerId]) => ({ award, playerId }));
  });
}

/** The combos in `after` that `before` didn't have: what an added event just unlocked. */
export function getNewCombos(before: readonly MatchCombo[], after: readonly MatchCombo[]): MatchCombo[] {
  const had = new Set(before.map((combo) => `${combo.award.id}:${combo.playerId}`));
  return after.filter((combo) => !had.has(`${combo.award.id}:${combo.playerId}`));
}

/** Each match's combos, by match ID, for the match lists. Matches without one are left out. */
export function getCombosByMatch(
  events: readonly { matchId: string; playerId: PlayerId; type: string }[],
  awards: readonly FunAwardConfig[] = FUN_AWARD_CONFIGS,
): Map<string, MatchCombo[]> {
  const byMatch = new Map<string, { playerId: PlayerId; type: string }[]>();
  for (const event of events) {
    const list = byMatch.get(event.matchId) ?? [];
    list.push(event);
    byMatch.set(event.matchId, list);
  }
  const combos = new Map<string, MatchCombo[]>();
  for (const [matchId, matchEvents] of byMatch) {
    const found = getMatchCombos(matchEvents, awards);
    if (found.length > 0) combos.set(matchId, found);
  }
  return combos;
}
