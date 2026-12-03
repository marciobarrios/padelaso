// Types for typed message keys in next-intl (web) and use-intl (native).
//
// Each app declares the augmentation itself, in a `global.d.ts` of its own
// (see the README). It can't live here: TypeScript resolves the augmented
// module from the declaring file, and pnpm may give this package a different
// copy of use-intl than the app's, which would leave the app's keys untyped.

import type spanish from "../messages/es.json";

export type { Locale } from "./locales";

/** The shape of every catalog. Spanish is the source of truth. */
export type Messages = typeof spanish;
