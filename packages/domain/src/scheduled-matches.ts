import type { Match, PlayerId, ScheduledMatch } from "./types";

/** What the database accepts for a scheduled match (MAR-795). */
export const DEFAULT_SPOTS = 4;
export const MAX_SPOTS = 16;
export const MAX_COURT_NUMBER = 99;
export const MAX_PLACE_LENGTH = 100;

/** How long a match waits for its result on Home. Later, it was never played or was recorded on its own. */
export const RESULT_WINDOW_DAYS = 7;

/** How long before the agreed time a match recorded on its own can be dated and still be that one. */
export const RECORDED_EARLIER_MS = 86_400_000;

/** How long before the agreed time a match can finish and still be that one, played early (MAR-814). */
export const PLAYED_EARLY_MS = 2 * 3_600_000;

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

/**
 * The scheduled matches nobody has recorded yet. `recorded` are the group's
 * matches that don't say which scheduled one they are: each stands for at most
 * one, the closest in time with the same four players that had started before
 * it finished, or was about to. It can be dated days later: the + button dates a
 * match when it's recorded (MAR-803).
 */
export function withoutRecorded(
  scheduled: ScheduledMatch[],
  recorded: Pick<Match, "date" | "team1" | "team2" | "finishedAt">[],
): ScheduledMatch[] {
  const four = (ids: PlayerId[]) => [...ids].sort().join();
  const pairs = scheduled.flatMap((match) => recorded.flatMap((result) => {
    const startsAt = Date.parse(match.startsAt);
    const later = new Date(result.date).getTime() - startsAt;
    const finished = result.finishedAt ? new Date(result.finishedAt).getTime() : Infinity;
    const early = finished <= startsAt;
    // finishedAt is when it was recorded; one dated well before the agreed time is another match, entered late.
    const datedBefore = early ? 2 * PLAYED_EARLY_MS : RECORDED_EARLIER_MS;
    const same = match.players.length === 4 && four(match.players) === four([...result.team1, ...result.team2]);
    if (!same || startsAt - finished > PLAYED_EARLY_MS || later < -datedBefore) return [];
    // Half a day further away, so one that had started earlier that day comes first.
    return [{ match, result, apart: Math.abs(later) + (early ? 12 * 3_600_000 : 0) }];
  })).sort((a, b) => a.apart - b.apart);

  const done = new Set<ScheduledMatch>();
  const used = new Set<(typeof recorded)[number]>();
  for (const { match, result } of pairs) {
    if (done.has(match) || used.has(result)) continue;
    done.add(match);
    used.add(result);
  }
  return scheduled.filter((match) => !done.has(match));
}
