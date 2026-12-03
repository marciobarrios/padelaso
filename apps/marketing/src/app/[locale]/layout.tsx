import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import { GeistSans } from "geist/font/sans";
import { GeistPixelSquare } from "geist/font/pixel";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { alternatesFor, type LocaleParams, localizedPath, ogLocales, resolveLocale, siteUrl } from "@/i18n/metadata";
import { routing } from "@/i18n/routing";
import "../globals.css";

const themeScript = `
  (function () {
    var preference;
    try {
      preference = window.localStorage.getItem("padelaso-theme");
    } catch (error) {}
    var theme = preference === "light" || preference === "dark"
      ? preference
      : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
  })();
`;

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
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f6efde",
};

export default async function LocaleLayout({ children, params }: LocaleParams & { children: React.ReactNode }) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  // Client components only read `common`; the page copy stays on the server.
  const { common } = await getMessages();

  return (
    <html
      lang={locale}
      className={`${GeistSans.variable} ${GeistPixelSquare.variable}`}
      suppressHydrationWarning
    >
      <body>
        <Script id="theme-preference" strategy="beforeInteractive">
          {themeScript}
        </Script>
        <NextIntlClientProvider messages={{ common }}>{children}</NextIntlClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
