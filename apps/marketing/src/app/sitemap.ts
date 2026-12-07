import type { MetadataRoute } from "next";
import { localizedPath, siteUrl } from "@/i18n/metadata";
import { routing, type Pathname } from "@/i18n/routing";

const pages: { pathname: Pathname; priority: number }[] = [
  { pathname: "/privacidad", priority: 0.3 },
  { pathname: "/terminos", priority: 0.3 },
  { pathname: "/asistentes", priority: 0.5 },
  { pathname: "/asistentes/chatgpt", priority: 0.5 },
  { pathname: "/asistentes/claude", priority: 0.5 },
  { pathname: "/asistentes/grok", priority: 0.5 },
  { pathname: "/", priority: 1 },
];

// The home page has always been listed without a trailing slash.
const url = (pathname: Pathname, locale: (typeof routing.locales)[number]) =>
  `${siteUrl}${localizedPath(pathname, locale)}`.replace(/\/$/, "");

/** Every page in every language, each listing its translations (hreflang) and x-default (Spanish). */
export default function sitemap(): MetadataRoute.Sitemap {
  return pages.flatMap(({ pathname, priority }) => {
    const languages = {
      ...Object.fromEntries(routing.locales.map((locale) => [locale, url(pathname, locale)])),
      "x-default": url(pathname, routing.defaultLocale),
    };
    return routing.locales.map((locale) => ({
      url: url(pathname, locale),
      ...(pathname === "/" && { lastModified: new Date() }),
      changeFrequency: "monthly" as const,
      priority,
      alternates: { languages },
    }));
  });
}
