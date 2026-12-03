// A translator for a given language, outside a page render:
// route handlers, MCP tools and other server code that knows the language it
// answers in. Inside a page or layout, use next-intl's `getTranslations` and
// `getFormatter` (server) or `useTranslations` and `useFormatter` (client).

import { createTranslator } from "next-intl";
import type { Locale } from "@padelaso/i18n";
import { formatMessage, type Translate } from "@padelaso/i18n/message";
import spanishMessages from "@padelaso/i18n/messages/es.json";
import { intlDefaults } from "./config";
import type { WriteMessage } from "./message";
import { loadMessages } from "./messages";

/**
 * Every message in `locale` (Spanish where a translation is missing), as
 * `t("common.retry")`. Scope it with `createTranslator` and a `namespace`
 * when a caller needs only one area.
 */
export async function getTranslator(locale: Locale) {
  return createTranslator({
    locale,
    messages: await loadMessages(locale),
    ...intlDefaults,
  });
}

/**
 * Spanish, ready as the module loads: for text built at import time, which
 * can't await `getTranslator` (MCP tool descriptions, the Shortcut's event
 * names). Elsewhere, use `getTranslator` with the reader's language.
 */
export const spanishTranslator = createTranslator({ locale: "es", messages: spanishMessages, ...intlDefaults });

/**
 * Writes the domain's messages (keys and values, MAR-318) with a translator:
 * `const write = messageWriter(await getTranslator(locale)); write(seasonName(season))`.
 */
export function messageWriter(t: object): WriteMessage {
  return (message) => formatMessage(t as Translate, message);
}
