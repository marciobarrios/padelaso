import { TIME_ZONE, withSpanishFallback } from "@padelaso/i18n";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

// Literal import paths so the bundler can split each catalog.
const catalogs = {
  es: () => import("../../messages/es.json"),
  en: () => import("../../messages/en.json"),
  ca: () => import("../../messages/ca.json"),
};

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

  const [spanish, catalog] = await Promise.all([catalogs.es(), catalogs[locale]()]);
  return {
    locale,
    // A message not translated yet shows in Spanish, as in the app.
    messages: locale === "es" ? spanish.default : withSpanishFallback(spanish.default, catalog.default),
    timeZone: TIME_ZONE,
  };
});
