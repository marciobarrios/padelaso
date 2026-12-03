import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Suspense } from "react";
import { GeistPixelSquare } from "geist/font/pixel";
import { Analytics } from "@vercel/analytics/next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { AuthProvider } from "@/components/auth/auth-provider";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/components/theme/theme-provider";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { LocaleCookieSync } from "@/i18n/locale-cookie-sync";
import { getAccountLocale } from "@/i18n/request-locale";
import "./globals.css";

export const metadata: Metadata = {
  title: "Padelaso",
  description: "Gamifica tus partidos de pádel con amigos",
};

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
  const [locale, account] = await Promise.all([getLocale(), getAccountLocale()]);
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
        <NextIntlClientProvider>
          <ThemeProvider>
            <AuthProvider>{children}</AuthProvider>
            <Suspense fallback={null}>
              <ThemeSwitcher />
            </Suspense>
          </ThemeProvider>
          {account !== undefined && <LocaleCookieSync account={account} />}
        </NextIntlClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
