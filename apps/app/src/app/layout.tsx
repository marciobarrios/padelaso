import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Suspense } from "react";
import { GeistPixelSquare } from "geist/font/pixel";
import { Analytics } from "@vercel/analytics/next";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/components/theme/theme-provider";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { LocaleCookieSync } from "@/i18n/locale-cookie-sync";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { getAccountLocale } from "@/i18n/request-locale";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("appName"), description: t("tagline") };
}

// iOS Home Screen web apps blur the top ~16px of the page, under the status
// bar. The top chrome (MobileShell, ThemeSwitcher) moves below it when this
// class is set.
const IOS_WEB_APP_SCRIPT = `if (navigator.standalone) document.documentElement.classList.add("ios-web-app");`;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [locale, messages, account] = await Promise.all([
    getLocale(),
    getMessages(),
    getAccountLocale(),
  ]);
  return (
    <html
      lang={locale}
      className={`${GeistPixelSquare.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-dvh flex flex-col pb-[env(safe-area-inset-bottom)]">
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <Script id="ios-web-app" strategy="beforeInteractive">
          {IOS_WEB_APP_SCRIPT}
        </Script>
        <IntlClientProvider locale={locale} messages={messages}>
          <ThemeProvider>
            <AuthProvider>{children}</AuthProvider>
            <Suspense fallback={null}>
              <ThemeSwitcher />
            </Suspense>
          </ThemeProvider>
          {account !== undefined && <LocaleCookieSync account={account} />}
        </IntlClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
