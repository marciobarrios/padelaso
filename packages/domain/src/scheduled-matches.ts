import type { PlayerId, ScheduledMatch } from "./types";

/** What the database accepts for a scheduled match (MAR-795). */
export const DEFAULT_SPOTS = 4;
export const MAX_SPOTS = 16;
export const MAX_COURT_NUMBER = 99;
export const MAX_PLACE_LENGTH = 100;

/** How long a match waits for its result on Home. Later, it was never played or was recorded on its own. */
export const RESULT_WINDOW_DAYS = 7;

/** Whether people can still sign up, or why not. */
export type ScheduledMatchState = "open" | "cancelled" | "started";

export function scheduledMatchState(match: { startsAt: string; cancelled: boolean }, now = Date.now()): ScheduledMatchState {
  if (match.cancelled) return "cancelled";
  return Date.parse(match.startsAt) <= now ? "started" : "open";
}

/**
 * The match with these sign-ups, in order: the first `spots` are in and the
 * rest wait. Mirrors the scheduled_match_places view, to show a sign-up before
 * the database answers.
 */
export function withSignUps(match: ScheduledMatch, order: PlayerId[]): ScheduledMatch {
  const players = order.slice(0, match.spots);
  return { ...match, players, waiting: order.slice(match.spots), spotsLeft: match.spots - players.length };
}
