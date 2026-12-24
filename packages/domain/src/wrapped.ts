// The yearly Wrapped, for one player and for the group (MAR-495, parent
// MAR-494). Each slide's data comes from the stats the apps already show,
// run over the year's sets: the numbers match those screens for the same
// period.
//
// - Year: the calendar year in the group's timezone (getLocalDate, as seasons).
// - Sets: eligible ones only (getEligibleMatchResult). Each `matches` row is a
//   set; the catalog says «sets», never «partidos».
// - Edition: "live" during the year, "final" from 1 January. The final edition
//   leaves out what was recorded or finished after the year ended, so a set
//   added later doesn't change it. The apps store what it read on its first
//   read (WrappedSnapshot, MAR-498), so a set corrected or deleted later
//   doesn't change it either.
// - Minimums (WRAPPED_RULES): a Wrapped below them, or a slide without data,
//   is not shown. Nothing is made up to fill a slide.
// - Group slides never name a deleted player or one who opted out
//   (`excludedPlayers`); their sets still count in the totals.
// - Ties: more sets, then the most recent, then the name (or the id).
// - Slide order follows MAR-494's lists.
//
// Returns codes, numbers and catalog keys (`wrapped` namespace), never text.

import { FUN_AWARD_CONFIGS, getEventConfig, matchHighlights, type FunAwardConfig } from "./events";
import { shownElo, highestElo } from "./elo-display";
import { computeGroupElo } from "./elo";
import { compareIds, getEligibleMatchResult, sortChronologically, toMicros } from "./matches";
import { message, type Message } from "./message";
import { calculatePlayerCardStats } from "./player-card";
import { computeSeasons, getLocalDate, getSeasonDates, sumGames } from "./seasons";
import {
  MIN_MATCHES_FOR_RATE,
  canonicalPairKey,
  computeFunAwards,
  getEventRecords,
  getMvpRankings,
  getPairStats,
  getPartnerStats,
  getPlayerRivalries,
  getPlayerVersusStats,
  namedRivalries,
  type PlayerRivalry,
} from "./stats";
import type { Match, MatchEvent, MatchEventType, MatchId, PlayerId, StatsVote } from "./types";

/** Minutes on court per day of play (one 1.5 h booking, 3 or 4 sets). */
export const SESSION_MINUTES = 90;

/** The approved minimums and list sizes. Callers may override any of them. */
export const WRAPPED_RULES = {
  /** Sets in the year a player needs for their Wrapped. */
  minPlayerSets: 5,
  /** Sets in the year the group needs for its Wrapped. */
  minGroupSets: 10,
  /** Players with a set in the year the group needs. */
  minGroupPlayers: 3,
  /** Sets together for a pair (partner of the year, top and horror pairs). */
  minSetsTogether: MIN_MATCHES_FOR_RATE,
  /** Decided sets against each other before a rivalry gets a name (MAR-482). */
  minRivalSets: MIN_MATCHES_FOR_RATE,
  /** Rated sets after the year's lowest Elo for a comeback. */
  minComebackSets: 5,
  /** Leave out archetypes built on mistakes (any event with negative sentiment). */
  archetypeExcludesMistakes: true,
  topMoments: 3,
  topPairs: 3,
  topRivalries: 3,
} as const;

export type WrappedRules = { -readonly [K in keyof typeof WRAPPED_RULES]: (typeof WRAPPED_RULES)[K] extends boolean ? boolean : number };

/** "live": still changing until 31 December. "final": frozen from 1 January. */
export type WrappedEdition = "live" | "final";

export interface WrappedInput {
  year: number;
  /** The group's IANA timezone (`groups.timezone`). */
  timeZone: string;
  /** The group's full history; other years and ineligible sets are left out. */
  matches: readonly Match[];
  events: readonly MatchEvent[];
  votes: readonly (StatsVote & { createdAt?: string | Date })[];
  /** Current players. Anyone missing (deleted) is never named. `emoji` is how the story and its share image write the name. */
  players: readonly { id: PlayerId; name: string; emoji?: string }[];
  /** Players who opted out of the group slides. */
  excludedPlayers?: ReadonlySet<PlayerId>;
  /** Deleted players and when, as for seasons (MAR-257). */
  deletedPlayers?: ReadonlyMap<PlayerId, string | Date>;
  /** When the Wrapped is read: decides the edition and which quarters have ended. */
  now: Date;
  rules?: Partial<WrappedRules>;
}

// ---------- Shared ----------

const localYear = (date: string | Date, timeZone: string) => Number(getLocalDate(date, timeZone).slice(0, 4));

/** Live until the year ends in the group's timezone, final from 1 January. */
export function getWrappedEdition(year: number, timeZone: string, now: Date): WrappedEdition {
  return localYear(now, timeZone) > year ? "final" : "live";
}

const editionLabel = (edition: WrappedEdition) => message(`wrapped.edition.${edition}`);

/** «≈ 57 horas en pista». */
export const hoursOnCourtLabel = (hours: number) => message("wrapped.hoursOnCourt", { hours });

const plays = (match: Match, playerId: PlayerId) => match.team1.includes(playerId) || match.team2.includes(playerId);
const teamOf = (match: Match, playerId: PlayerId) => (match.team1.includes(playerId) ? match.team1 : match.team2);

interface Year {
  year: number;
  timeZone: string;
  edition: WrappedEdition;
  rules: WrappedRules;
  /** Eligible sets of the year, oldest first. */
  sets: Match[];
  /** Every set of the group's history known when the edition was taken (all years), for the Elo replay. */
  known: Match[];
  /** The group's local date when read. */
  today: string;
  setIds: ReadonlySet<MatchId>;
  events: MatchEvent[];
  votes: StatsVote[];
  /** Microseconds of each set's date, for "most recent" tie-breaks. */
  playedAt: ReadonlyMap<MatchId, number>;
  nameOf: (id: PlayerId) => string | undefined;
  /** Current players: deleted ones are never named. */
  players: WrappedInput["players"];
}

function yearOf(input: WrappedInput): Year {
  const { year, timeZone } = input;
  const edition = getWrappedEdition(year, timeZone, input.now);
  // The final edition is what the data said when the year ended.
  const known = (instant: string | Date | null | undefined) =>
    edition === "live" || instant == null || localYear(instant, timeZone) <= year;
  const knownMatches = input.matches.filter((match) => known(match.createdAt) && known(match.finishedAt));
  const sets = sortChronologically(
    knownMatches.filter((match) => getEligibleMatchResult(match) !== null && localYear(match.date, timeZone) === year),
  );
  const setIds = new Set(sets.map((match) => match.id));
  const order = new Map(sets.map((match, index) => [match.id, index]));
  const names = new Map(input.players.map((player) => [player.id, player.name]));
  return {
    year,
    timeZone,
    edition,
    rules: { ...WRAPPED_RULES, ...input.rules },
    sets,
    known: knownMatches,
    today: getLocalDate(input.now, timeZone),
    setIds,
    // In play order, so results don't depend on the order the caller read them in.
    events: input.events
      .filter((event) => setIds.has(event.matchId) && known(event.createdAt))
      .map((event) => ({ event, set: order.get(event.matchId)!, recorded: toMicros(event.createdAt) }))
      .sort((a, b) => a.set - b.set || a.recorded - b.recorded || compareIds(a.event.id, b.event.id))
      .map(({ event }) => event),
    votes: input.votes.filter((vote) => setIds.has(vote.matchId) && known(vote.createdAt)),
    playedAt: new Map(sets.map((match) => [match.id, toMicros(match.date)])),
    nameOf: (id) => names.get(id),
    players: input.players,
  };
}

// ---------- Minimums ----------

const playerSets = (y: Year, playerId: PlayerId) => y.sets.filter((match) => plays(match, playerId));
const playerAvailable = (y: Year, sets: readonly Match[]) => sets.length >= y.rules.minPlayerSets;
/** `players`: how many played in the year, deleted and opted-out ones included. */
const groupAvailable = (y: Year, players: number) => y.sets.length >= y.rules.minGroupSets && players >= y.rules.minGroupPlayers;

/**
 * Whether the player's and the group's Wrapped meet their minimums: the
 * `available` of computePlayerWrapped and computeGroupWrapped, from the sets
 * alone. False for the player without a `playerId`.
 */
export function wrappedAvailability(
  input: Pick<WrappedInput, "year" | "timeZone" | "matches" | "now" | "rules">,
  playerId: PlayerId | null,
): { player: boolean; group: boolean } {
  const y = yearOf({ ...input, events: [], votes: [], players: [] });
  return {
    player: playerId !== null && playerAvailable(y, playerSets(y, playerId)),
    group: groupAvailable(y, new Set(y.sets.flatMap((match) => [...match.team1, ...match.team2])).size),
  };
}

// ---------- Snapshot (MAR-498) ----------

/**
 * The data the final edition reads, as it was on its first read from
 * 1 January: sets and moments known when the year ended, their votes, the
 * deleted players. Stored per group and year, so a set corrected or deleted
 * later doesn't change anyone's Wrapped. Names and opt-outs aren't in it:
 * they're read live, so a player who opts out or is deleted later is never
 * named. Plain JSON.
 */
export interface WrappedSnapshot {
  version: typeof WRAPPED_SNAPSHOT_VERSION;
  year: number;
  timeZone: string;
  matches: SnapshotMatch[];
  events: SnapshotEvent[];
  votes: StatsVote[];
  deletedPlayers: [PlayerId, string][];
}

// Only what the Wrapped reads: no account ids (`createdBy`, the voter), which
// deleting an account clears from the tables.
type SnapshotMatch = Pick<Match, "id" | "groupId" | "date" | "team1" | "team2" | "sets" | "createdAt" | "finishedAt">;
type SnapshotEvent = Pick<MatchEvent, "id" | "matchId" | "playerId" | "type" | "createdAt">;

export const WRAPPED_SNAPSHOT_VERSION = 1;

/** The final edition's snapshot of `input`. Throws during the year: the live edition is never stored. */
export function takeWrappedSnapshot(input: WrappedInput): WrappedSnapshot {
  const y = yearOf(input);
  if (y.edition !== "final") throw new Error(`The ${y.year} Wrapped is still live`);
  return {
    version: WRAPPED_SNAPSHOT_VERSION,
    year: y.year,
    timeZone: y.timeZone,
    // Every year's: the Elo is replayed over the whole history known then.
    matches: y.known.map(({ id, groupId, date, team1, team2, sets, createdAt, finishedAt }) => ({ id, groupId, date, team1, team2, sets, createdAt, finishedAt })),
    events: y.events.map(({ id, matchId, playerId, type, createdAt }) => ({ id, matchId, playerId, type, createdAt })),
    votes: y.votes.map(({ matchId, voteType, votedForPlayerId }) => ({ matchId, voteType, votedForPlayerId })),
    deletedPlayers: [...(input.deletedPlayers ?? [])].map(([id, at]) => [id, typeof at === "string" ? at : at.toISOString()]),
  };
}

/** The input for the final edition from its snapshot, with today's names, opt-outs and rules. */
export function fromWrappedSnapshot(
  snapshot: WrappedSnapshot,
  live: Pick<WrappedInput, "players" | "excludedPlayers" | "now" | "rules">,
): WrappedInput {
  return {
    year: snapshot.year,
    timeZone: snapshot.timeZone,
    matches: snapshot.matches,
    events: snapshot.events,
    votes: snapshot.votes,
    deletedPlayers: new Map(snapshot.deletedPlayers),
    players: live.players,
    excludedPlayers: live.excludedPlayers,
    now: live.now,
    rules: live.rules,
  };
}

/** Most recent set (microseconds) among those given, 0 for none. */
const latest = (y: Year, matchIds: Iterable<MatchId>) => {
  let at = 0;
  for (const id of matchIds) at = Math.max(at, y.playedAt.get(id) ?? 0);
  return at;
};

const byName = (y: Year) => (a: PlayerId, b: PlayerId) => compareIds(y.nameOf(a) ?? a, y.nameOf(b) ?? b) || compareIds(a, b);

const byNames = (y: Year) => (a: readonly PlayerId[], b: readonly PlayerId[]) => {
  const compare = byName(y);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const order = compare(a[i] ?? "", b[i] ?? "");
    if (order) return order;
  }
  return 0;
};

/** Days with at least one set, and the hours they add up to. */
export interface WrappedHours {
  days: number;
  minutes: number;
  /** minutes / 60 (a half for an odd number of days); shown as approximate. */
  hours: number;
  label: Message;
}

function hoursOf(y: Year, sets: readonly Match[]): WrappedHours | null {
  const days = new Set(sets.map((match) => getLocalDate(match.date, y.timeZone))).size;
  if (days === 0) return null;
  const minutes = days * SESSION_MINUTES;
  const hours = minutes / 60;
  return { days, minutes, hours, label: hoursOnCourtLabel(hours) };
}

/** The key with the most sets; ties go to the most recent, then the lowest key. */
function busiest<K extends string | number>(y: Year, sets: readonly Match[], keyOf: (match: Match) => K) {
  const tally = new Map<K, { sets: number; at: number }>();
  for (const match of sets) {
    const key = keyOf(match);
    const entry = tally.get(key) ?? { sets: 0, at: 0 };
    entry.sets++;
    entry.at = Math.max(entry.at, y.playedAt.get(match.id)!);
    tally.set(key, entry);
  }
  const [best] = [...tally].sort(
    ([ka, a], [kb, b]) => b.sets - a.sets || b.at - a.at || (ka < kb ? -1 : ka > kb ? 1 : 0),
  );
  return best ? { key: best[0], sets: best[1].sets } : null;
}

const monthOf = (y: Year) => (match: Match) => Number(getLocalDate(match.date, y.timeZone).slice(5, 7));

/** ISO weekday: 1 Monday … 7 Sunday. */
const weekdayOf = (y: Year) => (match: Match) => {
  const [year, month, day] = getLocalDate(match.date, y.timeZone).split("-").map(Number);
  return ((new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7) + 1;
};

type SlideOf<M> = { [K in keyof M & string]: { id: K; title: Message; shown: boolean; data: M[K] | null } }[keyof M & string];

function slide<M, K extends keyof M & string>(scope: "player" | "group", id: K, data: M[K] | null, available: boolean) {
  return { id, title: message(`wrapped.${scope}.slides.${id}`), shown: available && data !== null, data };
}

// ---------- Player ----------

export interface PlayerRival {
  playerId: PlayerId;
  /** Decided sets on opposite teams (getPlayerVersusStats). */
  sets: number;
  wins: number;
  losses: number;
}

export interface PlayerWrappedData {
  cover: { year: number };
  sets: { played: number; wins: number; losses: number; draws: number; winRate: number };
  calendar: { month: { month: number; sets: number }; weekday: { weekday: number; sets: number } };
  hours: WrappedHours;
  elo: {
    start: number;
    end: number;
    peak: number;
    low: number;
    /** The rise from the year's lowest Elo to the latest one; null below the minimum. */
    comeback: { from: number; to: number; gain: number; sets: number } | null;
  };
  partner: { playerId: PlayerId; sets: number; wins: number; winRate: number };
  /** «Tus piques»: one slide with all three. */
  rivals: { dominated: PlayerRival | null; nemesis: PlayerRival | null; mostPlayed: PlayerRival | null };
  signature: { type: MatchEventType; count: number };
  moments: {
    top: { type: MatchEventType; count: number }[];
    /** Most of one moment in a single set. */
    record: { type: MatchEventType; count: number; matchId: MatchId };
  };
  archetype: { awardId: string; emoji: string; title: Message; count: number };
}

export type PlayerWrappedSlide = SlideOf<PlayerWrappedData>;

export interface PlayerWrapped {
  year: number;
  playerId: PlayerId;
  edition: WrappedEdition;
  editionLabel: Message;
  /** At least WRAPPED_RULES.minPlayerSets sets; otherwise no slide is shown. */
  available: boolean;
  slides: PlayerWrappedSlide[];
}

/**
 * Named rivals of one player by the rules of MAR-482 (namedRivalries), at
 * least `minRivalSets` sets against each, plus the most played of them.
 * Deleted players are never named.
 */
function rivalsOf(y: Year, playerId: PlayerId, sets: readonly Match[]): PlayerWrappedData["rivals"] | null {
  const rivals = getPlayerRivalries(playerId, sets, y.players);
  const { dominates, nemesis } = namedRivalries(playerId, sets, y.players, y.rules.minRivalSets);
  const mostPlayed = rivals[0] && rivals[0].matches >= y.rules.minRivalSets ? rivals[0] : null;
  const strip = (rival: PlayerRivalry | null): PlayerRival | null =>
    rival ? { playerId: rival.rivalId, sets: rival.matches, wins: rival.wins, losses: rival.losses } : null;
  return dominates || nemesis || mostPlayed ? { dominated: strip(dominates), nemesis: strip(nemesis), mostPlayed: strip(mostPlayed) } : null;
}

const mistakeFree = (award: FunAwardConfig) => award.events.every((type) => getEventConfig(type).sentiment !== "negative");

/** The player's Wrapped for the year: every slide, with whether it's shown. */
export function computePlayerWrapped(input: WrappedInput & { playerId: PlayerId }): PlayerWrapped {
  const y = yearOf(input);
  const { playerId } = input;
  const sets = playerSets(y, playerId);
  const setIds = new Set(sets.map((match) => match.id));
  const events = y.events.filter((event) => event.playerId === playerId && setIds.has(event.matchId));
  const available = playerAvailable(y, sets);

  const card = calculatePlayerCardStats(playerId, sets, events);
  const { results } = card;
  const record: PlayerWrappedData["sets"] | null = sets.length
    ? {
        played: results.matches,
        wins: results.wins,
        losses: results.losses,
        draws: results.matches - results.wins - results.losses,
        winRate: results.winRate,
      }
    : null;

  const month = busiest(y, sets, monthOf(y));
  const weekday = busiest(y, sets, weekdayOf(y));
  const calendar = month && weekday ? { month: { month: month.key, sets: month.sets }, weekday: { weekday: weekday.key, sets: weekday.sets } } : null;

  // Replayed from the sets known at the edition's cutoff, so a set recorded
  // after the year ended doesn't move the final edition's ratings.
  const history = computeGroupElo(sets[0]?.groupId ?? "", y.known)
    .events.filter((event) => event.playerId === playerId && setIds.has(event.matchId))
    .sort((a, b) => a.sequence - b.sequence);
  let elo: PlayerWrappedData["elo"] | null = null;
  if (history.length) {
    // The earliest lowest point: the comeback counts every set after it.
    const lowIndex = history.reduce((low, event, i) => (event.ratingAfter < history[low].ratingAfter ? i : low), 0);
    const low = shownElo(history[lowIndex].ratingAfter);
    const end = shownElo(history[history.length - 1].ratingAfter);
    const after = history.length - 1 - lowIndex;
    elo = {
      start: shownElo(history[0].ratingBefore),
      end,
      peak: shownElo(highestElo(history)!),
      low,
      comeback: end > low && after >= y.rules.minComebackSets ? { from: low, to: end, gain: end - low, sets: after } : null,
    };
  }

  const together = new Map<PlayerId, MatchId[]>();
  for (const match of sets) {
    const partner = teamOf(match, playerId).find((id) => id !== playerId);
    if (partner) together.set(partner, [...(together.get(partner) ?? []), match.id]);
  }
  const [bestPartner] = getPartnerStats(playerId, sets)
    .filter((p) => p.matches >= y.rules.minSetsTogether && y.nameOf(p.partnerId) !== undefined)
    .sort(
      (a, b) =>
        b.winRate - a.winRate ||
        b.matches - a.matches ||
        latest(y, together.get(b.partnerId)!) - latest(y, together.get(a.partnerId)!) ||
        byName(y)(a.partnerId, b.partnerId),
    );
  const partner = bestPartner
    ? { playerId: bestPartner.partnerId, sets: bestPartner.matches, wins: bestPartner.wins, winRate: bestPartner.winRate }
    : null;

  const signature = card.signature ? { type: card.signature.event.type, count: card.signature.count } : null;

  const byType = new Map<MatchEventType, { count: number; at: number }>();
  const bySet = new Map<string, { type: MatchEventType; matchId: MatchId; count: number }>();
  for (const event of events) {
    const type = byType.get(event.type) ?? { count: 0, at: 0 };
    type.count++;
    type.at = Math.max(type.at, y.playedAt.get(event.matchId)!);
    byType.set(event.type, type);
    const key = `${event.matchId} ${event.type}`;
    const inSet = bySet.get(key) ?? { type: event.type, matchId: event.matchId, count: 0 };
    inSet.count++;
    bySet.set(key, inSet);
  }
  const top = [...byType]
    .sort(([ta, a], [tb, b]) => b.count - a.count || b.at - a.at || compareIds(ta, tb))
    .slice(0, y.rules.topMoments)
    .map(([type, { count }]) => ({ type, count }));
  const [setRecord] = [...bySet.values()].sort(
    (a, b) => b.count - a.count || y.playedAt.get(b.matchId)! - y.playedAt.get(a.matchId)! || compareIds(a.type, b.type),
  );
  const moments = setRecord ? { top, record: setRecord } : null;

  const awards = y.rules.archetypeExcludesMistakes ? FUN_AWARD_CONFIGS.filter(mistakeFree) : FUN_AWARD_CONFIGS;
  let archetype: PlayerWrappedData["archetype"] | null = null;
  for (const award of computeFunAwards(events, awards)) {
    const count = award.leaders.find((leader) => leader.playerId === playerId)?.count ?? 0;
    // Strictly more: on a tie the catalog's order decides.
    if (count > (archetype?.count ?? 0)) archetype = { awardId: award.id, emoji: award.emoji, title: award.title, count };
  }

  const data: { [K in keyof PlayerWrappedData]: PlayerWrappedData[K] | null } = {
    cover: sets.length ? { year: y.year } : null,
    sets: record,
    calendar,
    elo,
    partner,
    rivals: rivalsOf(y, playerId, sets),
    signature,
    archetype,
    hours: hoursOf(y, sets),
    moments,
  };
  return {
    year: y.year,
    playerId,
    edition: y.edition,
    editionLabel: editionLabel(y.edition),
    available,
    slides: (Object.keys(data) as (keyof PlayerWrappedData)[]).map(
      (id) => slide<PlayerWrappedData, typeof id>("player", id, data[id], available) as PlayerWrappedSlide,
    ),
  };
}

// ---------- Group ----------

export interface WrappedPair {
  players: [PlayerId, PlayerId];
  sets: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface WrappedRivalry {
  /** By name. */
  players: [PlayerId, PlayerId];
  /** Decided sets on opposite teams (getPlayerVersusStats). */
  sets: number;
  /** Wins of players[0] and players[1]. */
  wins: [number, number];
}

export interface GroupWrappedData {
  totals: { sets: number; players: number; moments: number };
  calendar: { month: { month: number; sets: number }; weekday: { weekday: number; sets: number } };
  hours: WrappedHours;
  /** The set with the most moments. A player the group slides can't name is null. */
  epicSet: {
    matchId: MatchId;
    date: string | Date;
    moments: number;
    team1: (PlayerId | null)[];
    team2: (PlayerId | null)[];
    sets: Match["sets"];
    /** Its standout moments (matchHighlights). */
    highlights: { type: MatchEventType; playerId: PlayerId | null; count: number }[];
  };
  /** Positive awards only; each null when nobody holds it. */
  awards: {
    faithful: { playerId: PlayerId; sets: number } | null;
    /** Most fun moments. */
    showman: { playerId: PlayerId; moments: number } | null;
    mvp: { playerId: PlayerId; votes: number } | null;
    goldenPair: WrappedPair | null;
  };
  /** Ended quarters of the year with a champion (rank 1 with the season minimum). */
  champions: { season: string; quarter: number; playerIds: PlayerId[]; points: number }[];
  /** Every moment type of the year, most repeated first, with its one-set record (getEventRecords). */
  moments: { type: MatchEventType; total: number; record: { playerId: PlayerId | null; count: number; matchId: MatchId } }[];
  rivalries: { mostRepeated: WrappedRivalry; top: WrappedRivalry[] };
  /** Winning records, best first. Same minimum as horrorPairs, never the same pair. */
  topPairs: WrappedPair[];
  /** Losing records, worst first. */
  horrorPairs: WrappedPair[];
}

export type GroupWrappedSlide = SlideOf<GroupWrappedData>;

export interface GroupWrapped {
  year: number;
  edition: WrappedEdition;
  editionLabel: Message;
  /** At least minGroupSets sets and minGroupPlayers players; otherwise no slide is shown. */
  available: boolean;
  slides: GroupWrappedSlide[];
}

/** The group's Wrapped for the year: every slide, with whether it's shown. */
export function computeGroupWrapped(input: WrappedInput): GroupWrapped {
  const y = yearOf(input);
  const excluded = input.excludedPlayers ?? new Set<PlayerId>();
  const named = (id: PlayerId) => y.nameOf(id) !== undefined && !excluded.has(id);
  const mask = (id: PlayerId) => (named(id) ? id : null);
  const compareName = byName(y);

  const setsOf = new Map<PlayerId, MatchId[]>();
  for (const match of y.sets) {
    for (const id of [...match.team1, ...match.team2]) setsOf.set(id, [...(setsOf.get(id) ?? []), match.id]);
  }
  const lastOf = (id: PlayerId) => latest(y, setsOf.get(id) ?? []);
  const available = groupAvailable(y, setsOf.size);

  const totals = y.sets.length ? { sets: y.sets.length, players: setsOf.size, moments: y.events.length } : null;

  const month = busiest(y, y.sets, monthOf(y));
  const weekday = busiest(y, y.sets, weekdayOf(y));
  const calendar = month && weekday ? { month: { month: month.key, sets: month.sets }, weekday: { weekday: weekday.key, sets: weekday.sets } } : null;

  const momentsBySet = new Map<MatchId, number>();
  for (const event of y.events) momentsBySet.set(event.matchId, (momentsBySet.get(event.matchId) ?? 0) + 1);
  const gap = (match: Match) => Math.abs(sumGames(match.sets, "team1Score") - sumGames(match.sets, "team2Score"));
  const [epic] = y.sets
    .filter((match) => momentsBySet.has(match.id))
    .sort(
      (a, b) =>
        momentsBySet.get(b.id)! - momentsBySet.get(a.id)! ||
        gap(a) - gap(b) ||
        y.sets.indexOf(b) - y.sets.indexOf(a),
    );
  const epicSet = epic
    ? {
        matchId: epic.id,
        date: epic.date,
        moments: momentsBySet.get(epic.id)!,
        team1: epic.team1.map(mask),
        team2: epic.team2.map(mask),
        sets: epic.sets,
        highlights: matchHighlights(y.events.filter((event) => event.matchId === epic.id)).map((h) => ({ ...h, playerId: mask(h.playerId) })),
      }
    : null;

  /** The named player with the highest count; ties: more sets, most recent, name. */
  const leader = (counts: Iterable<[PlayerId, number]>) =>
    [...counts]
      .filter(([id, count]) => named(id) && count > 0)
      .sort(
        ([a, ca], [b, cb]) =>
          cb - ca || (setsOf.get(b)?.length ?? 0) - (setsOf.get(a)?.length ?? 0) || lastOf(b) - lastOf(a) || compareName(a, b),
      )[0];
  const faithful = leader([...setsOf].map(([id, list]) => [id, list.length]));
  const momentsOf = new Map<PlayerId, number>();
  for (const event of y.events) {
    if (getEventConfig(event.type).sentiment === "fun") momentsOf.set(event.playerId, (momentsOf.get(event.playerId) ?? 0) + 1);
  }
  const showman = leader(momentsOf);
  const mvp = leader(getMvpRankings(y.votes).map(({ playerId, count }) => [playerId, count]));

  const pairSets = new Map<string, MatchId[]>();
  for (const match of y.sets) {
    for (const [a, b] of [match.team1, match.team2]) {
      const key = canonicalPairKey(a, b);
      pairSets.set(key, [...(pairSets.get(key) ?? []), match.id]);
    }
  }
  const pairAt = (pair: WrappedPair) => latest(y, pairSets.get(canonicalPairKey(...pair.players)) ?? []);
  const sortedPair = (a: PlayerId, b: PlayerId): [PlayerId, PlayerId] => (compareName(a, b) <= 0 ? [a, b] : [b, a]);
  const pairs: WrappedPair[] = getPairStats(y.sets)
    .filter((p) => p.matches >= y.rules.minSetsTogether && named(p.player1Id) && named(p.player2Id))
    .map((p) => ({ players: sortedPair(p.player1Id, p.player2Id), sets: p.matches, wins: p.wins, losses: p.losses, winRate: p.winRate }));
  const pairTieBreak = (a: WrappedPair, b: WrappedPair) => b.sets - a.sets || pairAt(b) - pairAt(a) || byNames(y)(a.players, b.players);
  const top = pairs
    .filter((p) => p.wins > p.losses)
    .sort((a, b) => b.winRate - a.winRate || pairTieBreak(a, b))
    .slice(0, y.rules.topPairs);
  const horror = pairs
    .filter((p) => p.losses > p.wins && !top.includes(p))
    .sort((a, b) => a.winRate - b.winRate || pairTieBreak(a, b))
    .slice(0, y.rules.topPairs);

  const awards = {
    faithful: faithful ? { playerId: faithful[0], sets: faithful[1] } : null,
    showman: showman ? { playerId: showman[0], moments: showman[1] } : null,
    mvp: mvp ? { playerId: mvp[0], votes: mvp[1] } : null,
    goldenPair: top[0] ?? null,
  };

  const champions = computeSeasons(y.sets, { timeZone: y.timeZone, deletedPlayers: input.deletedPlayers })
    .map((table) => {
      const winners = table.standings.filter((s) => s.rank === 1 && s.meetsMinimum && named(s.playerId));
      return {
        season: table.season,
        quarter: Number(table.season.slice(-1)),
        playerIds: winners.map((s) => s.playerId).sort(compareName),
        points: winners[0]?.points ?? 0,
      };
    })
    // A quarter still in play has a leader, not a champion.
    .filter((quarter) => quarter.playerIds.length > 0 && getSeasonDates(quarter.season).end < y.today);

  const totalsByType = new Map<MatchEventType, number>();
  for (const event of y.events) totalsByType.set(event.type, (totalsByType.get(event.type) ?? 0) + 1);
  // getEventRecords keeps the first of equal records, so feed it in tie-break
  // order: most recent set, then the player with more sets, then the name.
  const recordOrder = [...y.events].sort(
    (a, b) =>
      y.playedAt.get(b.matchId)! - y.playedAt.get(a.matchId)! ||
      (setsOf.get(b.playerId)?.length ?? 0) - (setsOf.get(a.playerId)?.length ?? 0) ||
      compareName(a.playerId, b.playerId),
  );
  const moments = [...getEventRecords(recordOrder, y.sets).values()]
    .map((record) => ({
      type: record.type,
      total: totalsByType.get(record.type)!,
      record: { playerId: mask(record.playerId), count: record.count, matchId: record.matchId },
    }))
    .sort((a, b) => b.total - a.total || compareIds(a.type, b.type));

  const versusSets = new Map<string, MatchId[]>();
  for (const match of y.sets) {
    if (getEligibleMatchResult(match) === "draw") continue;
    for (const a of match.team1) for (const b of match.team2) {
      const key = canonicalPairKey(a, b);
      versusSets.set(key, [...(versusSets.get(key) ?? []), match.id]);
    }
  }
  const rivalries = [...versusSets]
    .filter(([, list]) => list.length >= y.rules.minRivalSets)
    .flatMap(([key, list]): (WrappedRivalry & { at: number })[] => {
      const [a, b] = sortedPair(...(key.split(":") as [PlayerId, PlayerId]));
      if (!named(a) || !named(b)) return [];
      const versus = getPlayerVersusStats(a, b, y.sets);
      return [{ players: [a, b], sets: versus.matches, wins: [versus.player1Wins, versus.player2Wins], at: latest(y, list) }];
    })
    .sort((a, b) => b.sets - a.sets || b.at - a.at || byNames(y)(a.players, b.players))
    .map(({ at: _at, ...rivalry }) => rivalry);

  const data: { [K in keyof GroupWrappedData]: GroupWrappedData[K] | null } = {
    totals,
    calendar,
    epicSet,
    awards: Object.values(awards).some(Boolean) ? awards : null,
    champions: champions.length ? champions : null,
    hours: hoursOf(y, y.sets),
    moments: moments.length ? moments : null,
    rivalries: rivalries.length ? { mostRepeated: rivalries[0], top: rivalries.slice(0, y.rules.topRivalries) } : null,
    topPairs: top.length ? top : null,
    horrorPairs: horror.length ? horror : null,
  };
  return {
    year: y.year,
    edition: y.edition,
    editionLabel: editionLabel(y.edition),
    available,
    slides: (Object.keys(data) as (keyof GroupWrappedData)[]).map(
      (id) => slide<GroupWrappedData, typeof id>("group", id, data[id], available) as GroupWrappedSlide,
    ),
  };
}
