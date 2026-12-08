import { completeLocales, type Locale } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import english from "@padelaso/i18n/messages/en.json";
import catalan from "@padelaso/i18n/messages/ca.json";
import { withFallback } from "./locale";

// Every catalog ships in the bundle; each translation falls back to Spanish message by message.
export const catalogs = {
  es: spanish,
  en: withFallback(spanish, english),
  ca: withFallback(spanish, catalan),
} satisfies Record<Locale, typeof spanish>;

/** The languages settings offer: those with every message translated (MAR-324). */
export const languageChoices = completeLocales({ es: spanish, en: english, ca: catalan });
