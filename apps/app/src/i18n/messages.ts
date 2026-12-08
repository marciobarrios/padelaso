import type { Locale, Messages } from "@padelaso/i18n/types";

// Literal import paths, one per locale, so the bundler keeps each catalog in
// its own chunk.
const catalogs = {
  es: () => import("@padelaso/i18n/messages/es.json"),
  en: () => import("@padelaso/i18n/messages/en.json"),
  ca: () => import("@padelaso/i18n/messages/ca.json"),
} satisfies Record<Locale, () => Promise<{ default: object }>>;

/**
 * A locale's messages, with Spanish filling every message it doesn't have
 * yet, so a missing translation shows the Spanish text instead of its key.
 */
export function loadMessages(locale: Locale): Promise<Messages> {
  // The catalogs never change while the server runs: merge each locale once.
  loaded[locale] ??= Promise.all([catalogs.es(), catalogs[locale]()]).then(([spanish, catalog]) =>
    locale === "es" ? spanish.default : mergeMessages(spanish.default, catalog.default),
  );
  return loaded[locale];
}

const loaded: Partial<Record<Locale, Promise<Messages>>> = {};

type Catalog = { [key: string]: string | Catalog };

/**
 * Lays `translation` over `source`. Only keys that exist in `source` with the
 * same shape (message or namespace) are taken; the catalog check in
 * `@padelaso/i18n` reports the rest.
 */
export function mergeMessages<T extends object>(source: T, translation: object): T {
  const merged: Catalog = { ...(source as Catalog) };
  const translated = translation as Partial<Catalog>;
  for (const [key, value] of Object.entries(merged)) {
    const other = translated[key];
    if (typeof value === "string") {
      if (typeof other === "string") merged[key] = other;
    } else if (isCatalog(other)) {
      merged[key] = mergeMessages(value, other);
    }
  }
  return merged as T;
}

function isCatalog(value: unknown): value is Catalog {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
