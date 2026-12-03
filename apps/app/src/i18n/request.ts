// next-intl's request config, without i18n routing: URLs carry no locale.
// `getTranslations`, `getFormatter` and `NextIntlClientProvider` read it.

import { getRequestConfig } from "next-intl/server";
import { isLocale } from "@padelaso/i18n";
import { onIntlError, TIME_ZONE } from "./config";
import { loadMessages } from "./messages";
import { getRequestLocale } from "./request-locale";

export default getRequestConfig(async ({ locale: explicit }) => {
  // `getTranslations({ locale })` asks for a language explicitly (route
  // handlers answering in a given language); otherwise pick the visitor's.
  const locale = isLocale(explicit) ? explicit : await getRequestLocale();
  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: TIME_ZONE,
    onError: onIntlError,
  };
});
