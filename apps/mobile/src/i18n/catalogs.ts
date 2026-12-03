import { completeLocales, type Locale } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import english from "@padelaso/i18n/messages/en.json";
import { withFallback } from "./locale";

// Both catalogs ship in the bundle; English falls back to Spanish message by message.
export const catalogs = { es: spanish, en: withFallback(spanish, english) } satisfies Record<Locale, typeof spanish>;

/** The languages settings offer: those with every message translated (MAR-324). */
export const languageChoices = completeLocales({ es: spanish, en: english });
