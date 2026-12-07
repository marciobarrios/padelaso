import { defaultLocale, locales } from "@padelaso/i18n";
import { defineRouting } from "next-intl/routing";

/**
 * Spanish keeps the unprefixed URLs it always had (`/`, `/privacidad`);
 * English lives under `/en` with English slugs (`/en/privacy`).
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
  // alternatesFor in metadata.ts), so the proxy doesn't need to repeat them as Link headers.
  alternateLinks: false,
  pathnames: {
    "/": "/",
    "/asistentes": { es: "/asistentes", en: "/assistants" },
    "/asistentes/chatgpt": { es: "/asistentes/chatgpt", en: "/assistants/chatgpt" },
    "/asistentes/claude": { es: "/asistentes/claude", en: "/assistants/claude" },
    "/asistentes/grok": { es: "/asistentes/grok", en: "/assistants/grok" },
    "/privacidad": { es: "/privacidad", en: "/privacy" },
    "/terminos": { es: "/terminos", en: "/terms" },
  },
});

export type Pathname = keyof typeof routing.pathnames;
