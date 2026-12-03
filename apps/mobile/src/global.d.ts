// Typed message keys and locales for use-intl (see packages/i18n/README.md).
import type { Locale, Messages } from "@padelaso/i18n/types";

declare module "use-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
