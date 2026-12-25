// Picks the language for a web request (MAR-319). Pure: the request config
// reads the account setting, cookie and header, and passes them in.

import { isLocale, matchLocale, parseAcceptLanguage, type Locale } from "@padelaso/i18n";

/**
 * Caches the account's language for signed-out pages (sign-in, invite links).
 * Signed-in requests read the account setting itself, never this cookie, except
 * for the root layout's metadata, which skips the account to stay fast.
 */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** How long the `NEXT_LOCALE` cookie lasts, in seconds: a year. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The `NEXT_LOCALE` cookie's value, read in the browser. */
export function readLocaleCookie(): string | undefined {
  return document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
}

export interface LocaleSources {
  /**
   * The signed-in user's saved language, `null` for Automático, or
   * `undefined` when nobody is signed in (or the setting couldn't be read).
   */
  account?: Locale | null;
  /** The `NEXT_LOCALE` cookie. */
  cookie?: string | null;
  /** The `Accept-Language` header. */
  acceptLanguage?: string | null;
}

/**
 * The account's saved language, then (signed out only) the cookie, then the
 * browser's languages when Padelaso supports one, then Spanish.
 */
export function resolveLocale({ account, cookie, acceptLanguage }: LocaleSources): Locale {
  if (account) return account;
  const preferred = parseAcceptLanguage(acceptLanguage);
  // On Automático the browser decides; a cookie left from an older setting must not.
  if (account === undefined && isLocale(cookie)) preferred.unshift(cookie);
  return matchLocale(preferred);
}
