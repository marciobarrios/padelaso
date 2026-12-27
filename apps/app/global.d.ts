// Types for the "vitest" module that `bun test` provides.
/// <reference types="bun-types/vitest" />

import type { Locale } from "@padelaso/i18n/types";
import type { ClientMessages } from "@/i18n/messages";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: ClientMessages;
  }
}
