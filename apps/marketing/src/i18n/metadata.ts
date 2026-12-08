import type { Locale } from "@padelaso/i18n";
import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { getPathname } from "./navigation";
import { routing, type Pathname } from "./routing";

export const siteUrl = "https://padelaso.com";

/** Open Graph wants a territory; Spanish and Catalan are written for Spain, English for everyone else. */
export const ogLocales = { es: "es_ES", en: "en_US", ca: "ca_ES" } as const satisfies Record<Locale, string>;

/** Props of every page and layout under `[locale]`. */
export type LocaleParams = { params: Promise<{ locale: string }> };

/** Narrows a `[locale]` param, or 404s for anything that isn't a supported locale. */
export async function resolveLocale(params: LocaleParams["params"]): Promise<Locale> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  return locale;
}

/** The public path of a page in a language: `/privacy`, `/en/privacy`. */
export function localizedPath(pathname: Pathname, locale: Locale) {
  return getPathname({ href: pathname, locale });
}

/**
 * Canonical URL plus `hreflang` alternates for every language. `x-default`
 * points to Spanish, which is what an unprefixed URL has always served.
 */
export function alternatesFor(pathname: Pathname, locale: Locale): Metadata["alternates"] {
  return {
    canonical: localizedPath(pathname, locale),
    languages: {
      ...Object.fromEntries(routing.locales.map((l) => [l, localizedPath(pathname, l)])),
      "x-default": localizedPath(pathname, routing.defaultLocale),
    },
  };
}

/** Title, description, canonical, alternates and Open Graph for a page that isn't the home page. */
export function pageMetadata({
  pathname,
  locale,
  title,
  description,
}: {
  pathname: Pathname;
  locale: Locale;
  title: string;
  description: string;
}): Metadata {
  return {
    title,
    description,
    alternates: alternatesFor(pathname, locale),
    openGraph: {
      title,
      description,
      url: `${siteUrl}${localizedPath(pathname, locale)}`,
      locale: ogLocales[locale],
      // A page's own openGraph replaces the layout's, file-based image included.
      images: [{ url: `/${locale}/opengraph-image/share`, width: 1200, height: 630, type: "image/png" }],
    },
    twitter: { title, description },
  };
}
