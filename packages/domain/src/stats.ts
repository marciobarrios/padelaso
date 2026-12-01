import {
  Match,
  MatchEvent,
  PlayerId,
  MatchId,
  MatchEventType,
  StatsEvent,
  StatsVote,
} from "./types";
import { getSetWins } from "./matches";
import { type FunAwardConfig } from "./events";

export interface PlayerStats {
  playerId: PlayerId;
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  currentStreak: number;
  bestStreak: number;
}

export const RANKING_CONFIDENCE_MATCHES = 5;
export const MAX_MATCHES_FOR_RANKING = 10;

// ---------- Time ranges ----------

/** The stats page's periods: all time, or the last 90 or 30 days. */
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

/** Events of the given matches only, e.g. those of a time range. */
export function filterEventsToMatches<E extends Pick<StatsEvent, "matchId">>(
  events: E[],
  matches: Pick<Match, "id">[],
): E[] {
  const ids = new Set(matches.map((m) => m.id));
  return events.filter((e) => ids.has(e.matchId));
}

export function getMinimumMatchesForRanking(groupMatches: number): number {
  return Math.min(
    MAX_MATCHES_FOR_RANKING,
    Math.max(1, Math.ceil(groupMatches / 2)),
  );
}

export interface RankedPlayerStats extends PlayerStats {
  rankingScore: number;
  provisional: boolean;
}

export function getRankedPlayerStats(
  stats: PlayerStats[],
  minimumMatches = MAX_MATCHES_FOR_RANKING,
): RankedPlayerStats[] {
  const totalWins = stats.reduce((sum, player) => sum + player.wins, 0);
  const totalDecidedMatches = stats.reduce(
    (sum, player) => sum + player.wins + player.losses,
    0,
  );
  const groupWinRate =
    totalDecidedMatches > 0 ? totalWins / totalDecidedMatches : 0.5;

  return stats
    .map((player) => ({
      ...player,
      rankingScore:
        (player.wins + groupWinRate * RANKING_CONFIDENCE_MATCHES) /
        (player.matches + RANKING_CONFIDENCE_MATCHES),
      provisional: player.matches < minimumMatches,
    }))
    .sort(
      (a, b) =>
        Number(a.provisional) - Number(b.provisional) ||
        b.rankingScore - a.rankingScore ||
        b.matches - a.matches,
    );
}

/**
 * A group's ranking over the given matches: every listed player with at least
 * one match, with the threshold the group's match count sets.
 */
export function getGroupRanking(
  playerIds: PlayerId[],
  matches: Match[],
): { minimumMatches: number; ranked: RankedPlayerStats[] } {
  const minimumMatches = getMinimumMatchesForRanking(matches.length);
  const stats = playerIds
    .map((id) => calculatePlayerStats(id, matches))
    .filter((s) => s.matches > 0);
  return { minimumMatches, ranked: getRankedPlayerStats(stats, minimumMatches) };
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
