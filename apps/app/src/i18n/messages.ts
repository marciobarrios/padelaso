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

/**
 * The messages every page sends to the browser: all but the ones only the
 * native app, the Shortcut's replies or notifications (`getTranslator`) use. `global.d.ts`
 * types `useTranslations` with this, so reading a message left out here fails
 * the typecheck.
 */
export async function loadClientMessages(locale: Locale) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- left out on purpose
  const { native, notifications, shortcut, ...messages } = await loadMessages(locale);
  // The match form's texts, shared with the native app.
  return { ...messages, native: { record: native.record } };
}

export type ClientMessages = Awaited<ReturnType<typeof loadClientMessages>>;
