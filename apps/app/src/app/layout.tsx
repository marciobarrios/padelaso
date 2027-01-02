import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { AppearanceProvider } from "@/components/appearance";
import Script from "next/script";
import localFont from "next/font/local";
import { Analytics } from "@/components/analytics";
import { getLocale, getTranslations } from "next-intl/server";
import { AuthProvider } from "@/components/auth/auth-provider";
import { OptimisticProvider } from "@/components/optimistic-provider";
import { LOCALE_COOKIE, resolveLocale } from "@/i18n/locale";
import { LocaleCookieSync } from "@/i18n/locale-cookie-sync";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { loadClientMessages } from "@/i18n/messages";
import { getAccountLocale } from "@/i18n/request-locale";
import { appleItunesMetadata } from "@/lib/apple-app-store";
import { getSampleGroup, getServerAuth } from "@/lib/server-auth";
import "./padelaso.css";

export async function generateMetadata(): Promise<Metadata> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  // Every in-app navigation waits for this, so it doesn't ask Supabase for the account's language.
  const locale = resolveLocale({
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerList.get("accept-language"),
  });
  const t = await getTranslations({ locale, namespace: "common" });
  return {
    title: t("appName"),
    description: t("tagline"),
    // The Home Screen app draws under the status bar with white text, over our blue strip, instead of fading white into it.
    appleWebApp: { statusBarStyle: "black-translucent" },
    itunes: appleItunesMetadata(),
  };
}

const bricolage = localFont({
  src: "../fonts/bricolage-grotesque.woff2",
  weight: "200 800",
  declarations: [{ prop: "font-stretch", value: "75% 100%" }],
  variable: "--bricolage",
});
const mono = localFont({
  src: "../fonts/jetbrains-mono.woff2",
  weight: "400 600",
  variable: "--jetbrains",
});

// Standalone iOS blurs the area immediately below the status bar.
const IOS_WEB_APP_SCRIPT = `if (navigator.standalone) document.documentElement.classList.add("ios-web-app");`;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [locale, messages, account, auth, sampleGroup, cookieStore] = await Promise.all([
    getLocale(),
    getLocale().then(loadClientMessages),
    getAccountLocale(),
    getServerAuth(),
    getSampleGroup(),
    cookies(),
  ]);
  const saved = cookieStore.get("padelaso_appearance")?.value;
  const theme = saved === "light" || saved === "dark" ? saved : "system";
  return (
    <html
      lang={locale}
      data-theme={theme}
      className={`${bricolage.className} ${bricolage.variable} ${mono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-dvh flex flex-col pb-[env(safe-area-inset-bottom)]">
        {/* Connects to Supabase while the scripts load. Not react-dom's preconnect(): called from here, Next only
            puts it in the script data, too late, and React writes crossorigin="", which WebKit's source treats as a
            connection with credentials (WebKit bug 239119), so Supabase requests couldn't reuse it. */}
        {auth.user && (
          <link rel="preconnect" href={new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!.trim()).origin} crossOrigin="anonymous" />
        )}
        <Script id="ios-web-app" strategy="beforeInteractive">
          {IOS_WEB_APP_SCRIPT}
        </Script>
        <AppearanceProvider initial={theme}>
          <IntlClientProvider locale={locale} messages={messages}>
            <AuthProvider
              initialUserId={auth.user?.id}
              initialGroups={auth.user ? auth.groups : undefined}
              initialActiveGroupId={auth.groups.find((group) => group.id === auth.activeGroupId)?.id ?? auth.groups[0]?.id}
              sampleGroup={sampleGroup}
            >
              <OptimisticProvider>{children}</OptimisticProvider>
            </AuthProvider>
            {account !== undefined && <LocaleCookieSync account={account} />}
          </IntlClientProvider>
        </AppearanceProvider>
        <Analytics />
      </body>
    </html>
  );
}
