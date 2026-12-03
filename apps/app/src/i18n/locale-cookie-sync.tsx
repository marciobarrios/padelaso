"use client";

import { useEffect } from "react";
import type { Locale } from "@padelaso/i18n";
import { LOCALE_COOKIE } from "./locale";

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Copies a signed-in user's saved language into the `NEXT_LOCALE` cookie, so
 * signed-out pages (sign-in, invite links) keep it after they sign out.
 * Automático clears the cookie and leaves the choice to the browser.
 */
export function LocaleCookieSync({ account }: { account: Locale | null }) {
  useEffect(() => {
    if (readLocaleCookie() === (account ?? undefined)) return;
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = account
      ? `${LOCALE_COOKIE}=${account}; path=/; max-age=${ONE_YEAR}; samesite=lax${secure}`
      : `${LOCALE_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
  }, [account]);
  return null;
}

/** The `NEXT_LOCALE` cookie's value in the browser, if set. */
export function readLocaleCookie(): string | undefined {
  return document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
}
