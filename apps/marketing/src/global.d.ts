import type { Locale } from "@padelaso/i18n";
import type messages from "../messages/es.json";

// Typed keys and locales for next-intl. The marketing site has its own catalog
// (messages/), separate from the app's catalog in @padelaso/i18n.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
