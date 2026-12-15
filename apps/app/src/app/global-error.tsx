"use client";

import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { useEffect, useSyncExternalStore } from "react";
import { matchLocale, type Locale } from "@padelaso/i18n";
import { readLocaleCookie } from "@/i18n/locale";

// This page replaces the root layout, so it renders outside next-intl's
// provider and can't rely on the catalog loading. It carries its own copy.
const copy = {
  es: {
    title: "Error | Padelaso",
    heading: "Algo ha salido mal",
    body: "Inténtalo de nuevo en unos instantes.",
    retry: "Reintentar",
  },
  en: {
    title: "Error | Padelaso",
    heading: "Something went wrong",
    body: "Please try again in a moment.",
    retry: "Try again",
  },
  ca: {
    title: "Error | Padelaso",
    heading: "Alguna cosa ha anat malament",
    body: "Torna-ho a provar d'aquí a un moment.",
    retry: "Torna-ho a provar",
  },
} satisfies Record<Locale, Record<string, string>>;

/** The `NEXT_LOCALE` cookie, then the browser's languages, then Spanish. */
function browserLocale(): Locale {
  const cookie = readLocaleCookie();
  return matchLocale([...(cookie ? [cookie] : []), ...navigator.languages]);
}

const subscribe = () => () => {};

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // Spanish on the server; the browser's language once hydrated.
  const locale = useSyncExternalStore(subscribe, browserLocale, () => "es" as const);
  useEffect(() => {
    Sentry.captureException(error);
    // Errors that replace the root layout never reach window.onerror, so report them here too.
    posthog.captureException(error);
  }, [error]);

  const t = copy[locale];
  return (
    <html lang={locale}>
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui",
          background: "#2f57f5",
          color: "white",
          minHeight: "100dvh",
          display: "grid",
          placeContent: "center",
          paddingInline: 24,
        }}
      >
        <title>{t.title}</title>
        <h1 style={{ margin: 0 }}>{t.heading}</h1>
        <p style={{ margin: "8px 0 24px" }}>{t.body}</p>
        <button
          style={{
            background: "#ffe14d",
            color: "#14163a",
            fontWeight: 800,
            border: "3px solid #14163a",
            borderRadius: 14,
            padding: 14,
          }}
          onClick={() => retry()}
        >
          {t.retry}
        </button>
      </body>
    </html>
  );
}
