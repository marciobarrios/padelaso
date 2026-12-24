// The season challenge (MAR-778): one goal a season for the whole group, a
// number of matches. It's worked out here from earlier seasons once, when the
// season is first read, and stored (public.group_season_challenges), so
// correcting an older match later doesn't move it.

import { getEligibleMatchResult } from "./matches";
import { getSeasonKey, type SeasonMatch } from "./seasons";

export interface SeasonChallenge {
  /** e.g. "2026-Q4". */
  season: string;
  /** Matches to play in the season, all players together. */
  goal: number;
}

/** The goal of a group with no earlier season: about one match a week. */
export const FIRST_CHALLENGE_GOAL = 12;
/** A group's first quarter can be a few days long: never ask for less than this. */
export const MIN_CHALLENGE_GOAL = 6;

/**
 * The goal of `season`: a tenth more matches than the last season the group
 * played, and at least two more. Matches of `season` itself don't count, so it
 * doesn't matter when in the season it's worked out.
 */
export function seasonChallengeGoal(
  matches: readonly SeasonMatch[],
  { timeZone, season }: { timeZone: string; season: string },
): number {
  const played = new Map<string, number>();
  for (const match of matches) {
    const key = getSeasonKey(match.date, timeZone);
    // Keys sort chronologically ("2026-Q1" < "2026-Q4").
    if (key < season && getEligibleMatchResult(match)) played.set(key, (played.get(key) ?? 0) + 1);
  }
  const last = [...played.keys()].sort().at(-1);
  if (last === undefined) return FIRST_CHALLENGE_GOAL;
  const count = played.get(last)!;
  return Math.max(MIN_CHALLENGE_GOAL, count + Math.max(2, Math.ceil(count / 10)));
}
