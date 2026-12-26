import { defaultLocale, locales } from "@padelaso/i18n";
import { defineRouting } from "next-intl/routing";

/**
 * Paths are in English in every language, like the app's (`/players`,
 * `/stats`). Spanish is unprefixed (`/privacy`); English lives under `/en`
 * (`/en/privacy`). The old Spanish paths (`/privacidad`, `/asistentes`)
 * redirect permanently. next.config.ts has those redirects and the rewrites
 * that serve Spanish without a prefix; there is no proxy.
 *
 * The site never redirects by language: no cookie, no Accept-Language
 * detection, so shared links and search results stay stable. English browsers
 * get a dismissible suggestion on the home page instead (LanguageSuggestion).
 */
export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: "as-needed",
  localeDetection: false,
  localeCookie: false,
  // The pages render their own <link rel="alternate" hreflang> tags (see
  // alternatesFor in metadata.ts), so next-intl doesn't need to repeat them as Link headers.
  alternateLinks: false,
  pathnames: {
    "/": "/",
    "/assistants": "/assistants",
    "/assistants/chatgpt": "/assistants/chatgpt",
    "/assistants/claude": "/assistants/claude",
    "/assistants/grok": "/assistants/grok",
    "/privacy": "/privacy",
    "/terms": "/terms",
  },
});

export type Pathname = keyof typeof routing.pathnames;
