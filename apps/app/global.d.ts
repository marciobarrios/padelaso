import type { Locale, Messages } from "@padelaso/i18n/types";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
