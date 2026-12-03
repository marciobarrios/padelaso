// Settings shared by every translator and formatter in the web app, inside a
// request (request.ts) or outside one (translator.ts), and by the tests.

import { IntlErrorCode, type IntlError } from "next-intl";
import type { DateTimeFormatOptions } from "next-intl";

/**
 * Dates and times show in Spain's time zone, on the server and in the browser
 * alike, so server-rendered dates match the hydrated ones.
 */
export const TIME_ZONE = "Europe/Madrid";

/** A match's day, as in "jueves, 3 de diciembre": `format.dateTime(date, matchDay)`. */
export const matchDay = {
  weekday: "long",
  day: "numeric",
  month: "long",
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
