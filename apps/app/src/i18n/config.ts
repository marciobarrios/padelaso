// Settings shared by every translator and formatter in the web app, inside a
// request (request.ts) or outside one (translator.ts), and by the tests.

import { IntlErrorCode, type IntlError } from "next-intl";
import type { DateTimeFormatOptions } from "next-intl";
import { TIME_ZONE } from "@padelaso/i18n";

/** A match's day, as in "jueves, 3 de diciembre": `format.dateTime(date, matchDay)`. */
export const matchDay = {
  weekday: "long",
  day: "numeric",
  month: "long",
} as const satisfies DateTimeFormatOptions;

/** When a match starts, as in "20:00". */
export const matchTime = { hour: "numeric", minute: "2-digit" } as const satisfies DateTimeFormatOptions;

/** The same day where space is short, as in "jue, 3 dic". */
export const shortMatchDay = {
  weekday: "short",
  day: "numeric",
  month: "short",
} as const satisfies DateTimeFormatOptions;

/**
 * A missing message is logged in development only. Other errors (a broken
 * ICU message, a bad format) are always logged.
 */
export function onIntlError(error: IntlError) {
  if (error.code === IntlErrorCode.MISSING_MESSAGE) {
    if (process.env.NODE_ENV === "development") console.warn(error.message);
    return;
  }
  console.error(error);
}

/** The time zone and error handling every translator and formatter shares. */
export const intlDefaults = { timeZone: TIME_ZONE, onError: onIntlError };
