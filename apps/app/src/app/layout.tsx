import type { Metadata, Viewport } from "next";
import Script from "next/script";
import localFont from "next/font/local";
import { Analytics } from "@/components/analytics";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { AuthProvider } from "@/components/auth/auth-provider";
import { LocaleCookieSync } from "@/i18n/locale-cookie-sync";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { getAccountLocale } from "@/i18n/request-locale";
import { getServerAuth } from "@/lib/server-auth";
import "./padelaso.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("appName"), description: t("tagline") };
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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#2f57f5" },
    { media: "(prefers-color-scheme: dark)", color: "#1f3fd0" },
  ],
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [locale, messages, account, auth] = await Promise.all([
    getLocale(),
    getMessages(),
    getAccountLocale(),
    getServerAuth(),
  ]);
  return (
    <html
      lang={locale}
      className={`${bricolage.className} ${bricolage.variable} ${mono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-dvh flex flex-col pb-[env(safe-area-inset-bottom)]">
        <Script id="ios-web-app" strategy="beforeInteractive">
          {IOS_WEB_APP_SCRIPT}
        </Script>
        <IntlClientProvider locale={locale} messages={messages}>
          <AuthProvider
            initialUserId={auth.user?.id}
            initialGroups={auth.user ? auth.groups : undefined}
            initialActiveGroupId={auth.groups.find((group) => group.id === auth.activeGroupId)?.id ?? auth.groups[0]?.id}
          >
            {children}
          </AuthProvider>
          {account !== undefined && <LocaleCookieSync account={account} />}
        </IntlClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
