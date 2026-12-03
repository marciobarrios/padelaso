// next-intl's server functions for tests, in Spanish. Server Components and
// `generateMetadata` read them outside a request:
// `vi.mock("next-intl/server", () => import("@/test/intl-server"))`.

import { createFormatter, createTranslator } from "next-intl";
import spanish from "@padelaso/i18n/messages/es.json";
import { intlDefaults } from "@/i18n/config";

type Namespace = Parameters<typeof createTranslator<typeof spanish>>[0]["namespace"];

export async function getTranslations(namespace?: Namespace) {
  return createTranslator({ locale: "es", messages: spanish, namespace, ...intlDefaults });
}

export async function getFormatter() {
  return createFormatter({ locale: "es", ...intlDefaults });
}

export async function getLocale() {
  return "es" as const;
}
