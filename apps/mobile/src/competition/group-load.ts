// Pure parts of the group screens' loading, kept free of React Native and
// Supabase imports so node tests can run them (tests/group-load.test.mjs).
import type { GroupPlayer, GroupSummary, PlayerSummary, SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import type { GroupElo, PlayerRating } from "@padelaso/domain/elo";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import type { SeasonStandingsTable } from "@padelaso/domain/seasons";
import type { Match, MatchEvent, MatchVote } from "@padelaso/domain/types";

export type GroupLoadState<T> =
  | { status: "loading" }
  /** Not a group, or not one of the caller's (RLS makes them indistinguishable). */
  | { status: "missing" }
  | { status: "failed" }
  /** `stale`: the last refresh failed, so this is the previous load. */
  | { status: "ready"; data: T; stale: boolean };

/**
 * The state after a load or refresh settles: its data, «missing» for a null
 * result, or on failure the previous data marked stale (a failed refresh keeps
 * what was on screen) and otherwise «failed».
 */
export function settleGroupLoad<T>(
  previous: GroupLoadState<T>,
  outcome: { data: T | null } | { error: unknown },
): GroupLoadState<T> {
  if ("data" in outcome) return outcome.data ? { status: "ready", data: outcome.data, stale: false } : { status: "missing" };
  return previous.status === "ready" ? { ...previous, stale: true } : { status: "failed" };
}

/** «Nivel Elo»: never resets and doesn't depend on seasons, which only give the timezone and the season period. */
export interface GroupEloData {
  group: GroupSummary;
  seasons: Pick<GroupSeasons, "seasonsEnabled" | "timezone">;
  /** With who created each one: the player card offers editing to those the database lets. */
  players: GroupPlayer[];
  elo: GroupElo;
}

/**
 * The Elo screens' reads, started together. Membership decides first: a
 * non-member's other reads fail too, and that must show «missing», not
 * «failed». The season settings come with the group row, not from the season
 * rollover, so the ranking loads even when the season screen can't.
 */
export async function readGroupElo(reads: {
  member: () => Promise<(GroupSummary & Pick<GroupSeasons, "seasonsEnabled" | "timezone">) | null>;
  players: () => Promise<GroupPlayer[]>;
  elo: () => Promise<GroupElo>;
}): Promise<GroupEloData | null> {
  const rest = Promise.all([reads.players(), reads.elo()]);
  rest.catch(() => {});
  const member = await reads.member();
  if (!member) return null;
  const { seasonsEnabled, timezone, ...group } = member;
  const [players, elo] = await rest;
  return { group, seasons: { seasonsEnabled, timezone }, players, elo };
}

export interface GroupSeasonData {
  group: GroupSummary;
  seasons: GroupSeasons;
  tables: SeasonStandingsTable[];
  /** Every version of every closed season's snapshot, oldest first (MAR-240). */
  snapshots: SeasonSnapshot[];
  /** Each quarter's stored awards: live until the quarter closes (MAR-239). */
  awards: { season: string; awards: StoredSeasonAward[] }[];
  players: PlayerSummary[];
  ratings: PlayerRating[];
  matches: Match[];
}

/**
 * The season screen's reads, started together. Reading the seasons brings them
 * up to date (a rollover shows on the next load) and snapshots any season that
 * just closed, so the snapshots are read after it. Membership decides first: a
 * non-member's other reads fail too, and that must show «missing», not «failed».
 */
export async function readGroupSeason(reads: {
  member: () => Promise<GroupSummary | null>;
  seasons: () => Promise<GroupSeasons>;
  snapshots: () => Promise<SeasonSnapshot[]>;
  standings: () => Promise<SeasonStandingsTable[]>;
  awards: () => Promise<GroupSeasonData["awards"]>;
  players: () => Promise<PlayerSummary[]>;
  elo: () => Promise<GroupElo>;
  matches: () => Promise<Match[]>;
}): Promise<GroupSeasonData | null> {
  const seasonsRead = reads.seasons();
  const snapshotsRead = seasonsRead.then((seasons) => (seasons.seasonsEnabled ? reads.snapshots() : []));
  const tableReads = Promise.all([reads.standings(), reads.awards(), reads.players(), reads.elo(), reads.matches()]);
  seasonsRead.catch(() => {});
  snapshotsRead.catch(() => {});
  tableReads.catch(() => {});
  const group = await reads.member();
  if (!group) return null;
  const seasons = await seasonsRead;
  // Disabled seasons show only a notice: the table reads don't matter.
  if (!seasons.seasonsEnabled)
    return { group, seasons, tables: [], snapshots: [], awards: [], players: [], ratings: [], matches: [] };
  const [[tables, awards, players, elo, matches], snapshots] = await Promise.all([tableReads, snapshotsRead]);
  return { group, seasons, tables, snapshots, awards, players, ratings: elo.ratings, matches };
}

/** The Stats screen's data (MAR-613); the group home's stats panel reads `GroupStatsData` instead. */
export interface StatsScreenData {
  group: GroupSummary;
  seasons: GroupSeasons;
  /** Which quarters had matches, for the season picker (as `buildSeasonOptions` reads them). */
  tables: SeasonStandingsTable[];
  players: GroupPlayer[];
  matches: Match[];
  events: MatchEvent[];
  votes: MatchVote[];
}

/**
 * The Stats screen's reads, started together: what the web's Stats page reads
 * for its General, Parejas and Eventos tabs, plus the seasons for the period
 * picker. Membership decides first: a non-member's other reads fail too, and
 * that must show «missing», not «failed».
 */
export async function readGroupStats(reads: {
  member: () => Promise<GroupSummary | null>;
  seasons: () => Promise<GroupSeasons>;
  standings: () => Promise<SeasonStandingsTable[]>;
  players: () => Promise<GroupPlayer[]>;
  matches: () => Promise<Match[]>;
  events: () => Promise<MatchEvent[]>;
  votes: () => Promise<MatchVote[]>;
}): Promise<StatsScreenData | null> {
  const seasonsRead = reads.seasons();
  // Disabled seasons offer no season to pick: their standings don't matter.
  const tablesRead = seasonsRead.then((seasons) => (seasons.seasonsEnabled ? reads.standings() : []));
  const rest = Promise.all([reads.players(), reads.matches(), reads.events(), reads.votes()]);
  seasonsRead.catch(() => {});
  tablesRead.catch(() => {});
  rest.catch(() => {});
  const group = await reads.member();
  if (!group) return null;
  const [seasons, tables, [players, matches, events, votes]] = await Promise.all([seasonsRead, tablesRead, rest]);
  return { group, seasons, tables, players, matches, events, votes };
}
