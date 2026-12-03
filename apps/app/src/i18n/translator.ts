// Translators and formatters for a given language, outside a page render:
// route handlers, MCP tools and other server code that knows the language it
// answers in. Inside a page or layout, use next-intl's `getTranslations` and
// `getFormatter` (server) or `useTranslations` and `useFormatter` (client).

import { createFormatter, createTranslator } from "next-intl";
import type { Locale } from "@padelaso/i18n";
import { onIntlError, TIME_ZONE } from "./config";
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
    timeZone: TIME_ZONE,
    onError: onIntlError,
  });
}

/** Dates, numbers and lists in `locale`, in the app's time zone. */
export function getFormatterFor(locale: Locale) {
  return createFormatter({ locale, timeZone: TIME_ZONE, onError: onIntlError });
}
