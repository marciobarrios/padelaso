"use client";

import { useEffect } from "react";
import type { Locale } from "@padelaso/i18n";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, readLocaleCookie } from "./locale";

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
      ? `${LOCALE_COOKIE}=${account}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax${secure}`
      : `${LOCALE_COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; samesite=lax${secure}`;
  }, [account]);
  return null;
}
