import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { appleItunesMetadata } from "@/apple-app-store";
import { alternatesFor, type LocaleParams, localizedPath, ogLocales, resolveLocale, siteUrl } from "@/i18n/metadata";
import { routing } from "@/i18n/routing";
import "../globals.css";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "site" });
  const title = t("title");

  return {
    metadataBase: new URL(siteUrl),
    title,
    description: t("description"),
    alternates: alternatesFor("/", locale),
    openGraph: {
      type: "website",
      locale: ogLocales[locale],
      alternateLocale: routing.locales.filter((l) => l !== locale).map((l) => ogLocales[l]),
      url: localizedPath("/", locale),
      siteName: "Padelaso",
      title,
      description: t("shareDescription"),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: t("shareDescription"),
    },
    itunes: appleItunesMetadata(),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2f57f5",
};

export default async function LocaleLayout({ children, params }: LocaleParams & { children: React.ReactNode }) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  // Client components only read `common`; the page copy stays on the server.
  const { common } = await getMessages();

  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider messages={{ common }}>{children}</NextIntlClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
