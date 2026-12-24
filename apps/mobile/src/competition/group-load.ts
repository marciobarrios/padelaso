// Pure parts of the group screens' loading, kept free of React Native and
// Supabase imports so node tests can run them (tests/group-load.test.mjs).
import type { GroupPlayer, GroupSummary, PlayerSummary, SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import type { GroupElo, PlayerRating } from "@padelaso/domain/elo";
import type { SeasonChallenge } from "@padelaso/domain/season-challenge";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import type { SeasonStandingsTable } from "@padelaso/domain/seasons";
import type { Match } from "@padelaso/domain/types";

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
  /** Each season's shared goal (MAR-778), oldest first; empty when they couldn't be read. */
  challenges: SeasonChallenge[];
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
  challenges: (seasons: GroupSeasons) => Promise<SeasonChallenge[]>;
  standings: () => Promise<SeasonStandingsTable[]>;
  awards: () => Promise<GroupSeasonData["awards"]>;
  players: () => Promise<PlayerSummary[]>;
  ratings: () => Promise<PlayerRating[]>;
  matches: () => Promise<Match[]>;
}): Promise<GroupSeasonData | null> {
  const seasonsRead = reads.seasons();
  const snapshotsRead = seasonsRead.then((seasons) => (seasons.seasonsEnabled ? reads.snapshots() : []));
  // Never worth failing the season for.
  const challengesRead = seasonsRead.then((seasons) => reads.challenges(seasons)).catch(() => []);
  // The first challenges read stores the season's goal, which can grant its award.
  const awardsRead = challengesRead.then(() => reads.awards());
  const tableReads = Promise.all([reads.standings(), awardsRead, reads.players(), reads.ratings(), reads.matches()]);
  seasonsRead.catch(() => {});
  snapshotsRead.catch(() => {});
  tableReads.catch(() => {});
  const group = await reads.member();
  if (!group) return null;
  const seasons = await seasonsRead;
  // Disabled seasons show only a notice: the table reads don't matter.
  if (!seasons.seasonsEnabled)
    return { group, seasons, tables: [], snapshots: [], challenges: [], awards: [], players: [], ratings: [], matches: [] };
  const [[tables, awards, players, ratings, matches], snapshots, challenges] = await Promise.all([
    tableReads,
    snapshotsRead,
    challengesRead,
  ]);
  return { group, seasons, tables, snapshots, challenges, awards, players, ratings, matches };
}
