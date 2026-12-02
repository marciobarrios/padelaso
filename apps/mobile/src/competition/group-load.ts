// Pure parts of the group screens' loading, kept free of React Native and
// Supabase imports so node tests can run them (tests/group-load.test.mjs).
import type { GroupSummary, PlayerSummary } from "@padelaso/data/queries";
import type { GroupElo } from "@padelaso/domain/elo";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";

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
  players: PlayerSummary[];
  elo: GroupElo;
}

/**
 * The Elo screens' reads, started together. Membership decides first: a
 * non-member's other reads fail too, and that must show «missing», not «failed».
 */
export async function readGroupElo(reads: {
  member: () => Promise<GroupSummary | null>;
  seasons: () => Promise<Pick<GroupSeasons, "seasonsEnabled" | "timezone">>;
  players: () => Promise<PlayerSummary[]>;
  elo: () => Promise<GroupElo>;
}): Promise<GroupEloData | null> {
  const rest = Promise.all([reads.seasons(), reads.players(), reads.elo()]);
  rest.catch(() => {});
  const group = await reads.member();
  if (!group) return null;
  const [{ seasonsEnabled, timezone }, players, elo] = await rest;
  return { group, seasons: { seasonsEnabled, timezone }, players, elo };
}
