// A translator for a given language, outside a page render:
// route handlers, MCP tools and other server code that knows the language it
// answers in. Inside a page or layout, use next-intl's `getTranslations` and
// `getFormatter` (server) or `useTranslations` and `useFormatter` (client).

import { createFormatter, createTranslator } from "next-intl";
import type { Locale } from "@padelaso/i18n";
import { messageWriter, type WriteMessage } from "@padelaso/i18n/message";
import spanishMessages from "@padelaso/i18n/messages/es.json";
import { intlDefaults } from "./config";
import { loadMessages } from "./messages";

/**
 * Every message in `locale` (Spanish where a translation is missing), as
 * `t("common.retry")`. One translator per language, so its parsed messages
 * are reused across requests.
 */
export function getTranslator(locale: Locale) {
  translators[locale] ??= createLocaleTranslator(locale);
  return translators[locale];
}

async function createLocaleTranslator(locale: Locale) {
  return createTranslator({
    locale,
    messages: await loadMessages(locale),
    ...intlDefaults,
  });
}

const translators: Partial<Record<Locale, ReturnType<typeof createLocaleTranslator>>> = {};

/** Dates and numbers as `locale` writes them. */
export const getFormatter = (locale: Locale) => createFormatter({ locale, ...intlDefaults });

/**
 * Writes the domain's messages (keys and values, MAR-318) in `locale`:
 * `const write = await getMessageWriter(locale); write(seasonName(season))`.
 * One writer per language, so its parsed messages are reused across requests.
 */
export function getMessageWriter(locale: Locale): Promise<WriteMessage> {
  writers[locale] ??= getTranslator(locale).then(messageWriter);
  return writers[locale];
}

const writers: Partial<Record<Locale, Promise<WriteMessage>>> = {};

/**
 * Spanish, ready as the module loads: for text built at import time, which
 * can't await `getMessageWriter` (MCP tool descriptions, the Shortcut's event
 * names). Elsewhere, use `getMessageWriter` with the reader's language.
 */
export const writeSpanish = messageWriter(
  createTranslator({ locale: "es", messages: spanishMessages, ...intlDefaults }),
);
