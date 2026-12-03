// Settings shared by every translator and formatter in the web app, inside a
// request (request.ts) or outside one (translator.ts), and by the tests.

import { IntlErrorCode, type IntlError } from "next-intl";
import type { DateTimeFormatOptions } from "next-intl";

/**
 * Dates and times show in Spain's time zone, on the server and in the browser
 * alike, so server-rendered dates match the hydrated ones.
 */
export const TIME_ZONE = "Europe/Madrid";

/** Date formats the app reuses, for `format.dateTime(date, matchDay)`. */
export const matchDay = {
  weekday: "long",
  day: "numeric",
  month: "long",
} as const satisfies DateTimeFormatOptions;

export const shortDay = { day: "numeric", month: "short" } as const satisfies DateTimeFormatOptions;

export const shortDateTime = {
  dateStyle: "short",
  timeStyle: "short",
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
