// Type-level test, checked by `pnpm typecheck` (not run by Vitest). It declares
// the same augmentation an app adds to its `global.d.ts` (see the README), then
// shows that unknown keys, namespaces and locales fail tsc.

import { createTranslator } from "use-intl";

import spanish from "../messages/es.json";
import type { Locale, Messages } from "../src/types";

declare module "use-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}

const t = createTranslator({ locale: "es", messages: spanish, namespace: "common" });
t("retry");
// @ts-expect-error misspelt key
t("retyr");
// @ts-expect-error unknown namespace
createTranslator({ locale: "es", messages: spanish, namespace: "nope" });
// @ts-expect-error unsupported locale
createTranslator({ locale: "fr", messages: spanish });
