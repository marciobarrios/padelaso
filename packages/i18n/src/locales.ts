/** Languages the apps can show, as language-only BCP 47 tags. Spanish first. */
export const locales = ["es", "en", "ca"] as const;

export type Locale = (typeof locales)[number];

/** Spanish is the source language and the last fallback. */
export const defaultLocale: Locale = "es";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

/**
 * Picks the first supported language from a list of preferred language tags,
 * most preferred first (an account setting, a cookie, `navigator.languages`,
 * Accept-Language entries already sorted by weight, or the phone's languages).
 * Only the language part counts: `en-GB` and `en_US` both match `en`.
 * Falls back to Spanish when nothing matches.
 */
export function matchLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const language = tag.trim().split(/[-_]/)[0]?.toLowerCase();
    if (isLocale(language)) return language;
  }
  return defaultLocale;
}
