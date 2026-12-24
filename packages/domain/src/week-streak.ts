// Weeks in a row with a match (MAR-777), for a whole group or one player.
// Worked out from the matches each time, so an edited or deleted match corrects
// it. Playing is what counts: the result doesn't matter.

import { getWeekStart } from "./season-awards";
import { isMatchFinished } from "./season-lifecycle";
import type { Match } from "./types";

export interface WeekStreak {
  /** Weeks in a row up to now. This week only adds: until it ends, not having played yet doesn't break the streak. */
  current: number;
  /** The longest streak ever, the current one included. */
  record: number;
}

/** The streak of these matches, in Monday–Sunday weeks of the group's timezone. */
export function weekStreak(
  matches: readonly Pick<Match, "date" | "finishedAt">[],
  timeZone: string,
  now: string | Date = new Date(),
): WeekStreak {
  const weekNumber = (date: string | Date) => Date.parse(getWeekStart(date, timeZone)) / (7 * 24 * 60 * 60 * 1000);
  const thisWeek = weekNumber(now);
  const weeks = [...new Set(matches.filter(isMatchFinished).map((match) => weekNumber(match.date)))]
    .filter((week) => week <= thisWeek)
    .sort((a, b) => a - b);

  let run = 0;
  let record = 0;
  weeks.forEach((week, index) => {
    run = week - weeks[index - 1] === 1 ? run + 1 : 1;
    record = Math.max(record, run);
  });
  const last = weeks[weeks.length - 1];
  return { current: last !== undefined && thisWeek - last <= 1 ? run : 0, record };
}
