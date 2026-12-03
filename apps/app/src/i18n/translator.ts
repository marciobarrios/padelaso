// A translator for a given language, outside a page render:
// route handlers, MCP tools and other server code that knows the language it
// answers in. Inside a page or layout, use next-intl's `getTranslations` and
// `getFormatter` (server) or `useTranslations` and `useFormatter` (client).

import { createTranslator } from "next-intl";
import type { Locale } from "@padelaso/i18n";
import { intlDefaults } from "./config";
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
