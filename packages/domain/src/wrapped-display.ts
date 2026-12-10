// When the yearly Wrapped shows (MAR-496, parent MAR-494). The Wrapped of a
// year opens on 1 December, as a "live" edition (wrapped.ts). Home shows its
// banner until 31 January of the next year; afterwards it stays reachable
// from Settings. Dates are the group's. Colours live in wrapped-palette.ts.
// Also the tone rule both the story and the share images follow.

import { getEventConfig } from "./events";
import { getLocalDate } from "./seasons";
import type { MatchEventType } from "./types";

/** Fun events that are still one person's mistake. */
const FUN_MISTAKES: ReadonlySet<MatchEventType> = new Set(["raquetazo_companero", "tocaste_techo"]);

/**
 * Whether the group's Wrapped, in the story or in a share image, may name who
 * did this moment: teasing pairs and duels is fine, singling out one person's
 * mistake never is (MAR-496).
 */
export function namesWhoDidIt(type: MatchEventType): boolean {
  return getEventConfig(type).sentiment !== "negative" && !FUN_MISTAKES.has(type);
}

/** The first year with a Wrapped. */
export const FIRST_WRAPPED_YEAR = 2026;

/** The month (1–12) each year's Wrapped opens, as a live edition. */
const OPENS_IN_MONTH = 12;

/** The month of the next year until which Home shows the banner (inclusive). */
const BANNER_UNTIL_MONTH = 1;

const localYearMonth = (now: Date, timeZone: string) => {
  const [year, month] = getLocalDate(now, timeZone).split("-").map(Number);
  return { year, month };
};

/**
 * The newest Wrapped that can be opened in the group's timezone: this year's
 * from 1 December, otherwise last year's. Null before the first one opens.
 */
export function latestWrappedYear(now: Date, timeZone: string): number | null {
  const { year, month } = localYearMonth(now, timeZone);
  const latest = month >= OPENS_IN_MONTH ? year : year - 1;
  return latest >= FIRST_WRAPPED_YEAR ? latest : null;
}

/**
 * The year whose banner Home shows: from 1 December to 31 January in the
 * group's timezone. Null outside that window.
 */
export function wrappedBannerYear(now: Date, timeZone: string): number | null {
  const { year, month } = localYearMonth(now, timeZone);
  const shown = month >= OPENS_IN_MONTH ? year : month <= BANNER_UNTIL_MONTH ? year - 1 : null;
  return shown !== null && shown >= FIRST_WRAPPED_YEAR ? shown : null;
}
