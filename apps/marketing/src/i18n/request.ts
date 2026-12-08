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

  return { locale, messages: (await catalogs[locale]()).default };
});
