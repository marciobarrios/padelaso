/**
 * Languages the apps show and offer, as language-only BCP 47 tags. Spanish
 * first. Only complete translations belong here: browsers, phones and accounts
 * are matched against this list, and the marketing site publishes a page per
 * language.
 */
export const locales = ["es", "en", "ca"] as const;

export type Locale = (typeof locales)[number];

/**
 * Languages still being translated or reviewed. Their catalogs are checked like
 * any other, but the apps don't offer or match them. Portuguese is European
 * Portuguese (pt-PT); see GLOSSARY.md. Move a tag to `locales` (and add it
 * to `localeNames` and the loaders) once `--require-complete=<tag>` passes and
 * a fluent speaker has reviewed the catalog.
 */
export const draftLocales = ["pt", "fr", "it", "de"] as const;

/** A language with a catalog in `messages/`: shown or still being translated. */
export type CatalogLocale = Locale | (typeof draftLocales)[number];

export function isCatalogLocale(value: unknown): value is CatalogLocale {
  return isLocale(value) || (draftLocales as readonly unknown[]).includes(value);
}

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
  ca: "Català",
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
