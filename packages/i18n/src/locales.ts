/** Languages the apps can show, as language-only BCP 47 tags. Spanish first. */
export const locales = ["es", "en"] as const;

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

/**
 * Each language's name, written in that language, as the language picker
 * lists it. It doesn't change with the app's language.
 */
export const localeNames: Readonly<Record<Locale, string>> = {
  es: "Español",
  en: "English",
};

/**
 * The languages whose catalog has every Spanish message, Spanish first: the
 * ones settings offer. A language still being translated stays out, so the
 * picker appears once a second language is complete. Pass the catalogs as
 * stored, before any Spanish fallback is merged in.
 */
export function completeLocales(catalogs: Readonly<Record<Locale, object>>): Locale[] {
  return locales.filter((locale) => hasEveryMessage(catalogs[defaultLocale], catalogs[locale]));
}

function hasEveryMessage(source: object, translation: unknown): boolean {
  if (typeof translation !== "object" || translation === null) return false;
  const translated = translation as Record<string, unknown>;
  return Object.entries(source).every(([key, message]) =>
    typeof message === "string"
      ? typeof translated[key] === "string"
      : hasEveryMessage(message as object, translated[key]),
  );
}
