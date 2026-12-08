import { withSpanishFallback } from "@padelaso/i18n";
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
    locale === "es" ? spanish.default : withSpanishFallback(spanish.default, catalog.default),
  );
  return loaded[locale];
}

const loaded: Partial<Record<Locale, Promise<Messages>>> = {};
