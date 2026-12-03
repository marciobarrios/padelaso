import { cache } from "react";
import { cookies, headers } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import type { Locale } from "@padelaso/i18n";
import { getMyLocalePreference } from "@padelaso/data/queries";
import { getServerAuth } from "@/lib/server-auth";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { LOCALE_COOKIE, resolveLocale } from "./locale";

/**
 * The signed-in user's saved language, `null` for Automático, or `undefined`
 * when nobody is signed in. A failed read counts as signed out, so the page
 * still renders in the cookie's or the browser's language.
 */
export const getAccountLocale = cache(async (): Promise<Locale | null | undefined> => {
  const { user } = await getServerAuth();
  if (!user) return undefined;
  try {
    return await getMyLocalePreference(await createServerSupabaseClient());
  } catch (error) {
    Sentry.captureException(error);
    return undefined;
  }
});

/** The language for this request. See `resolveLocale` for the order. */
export const getRequestLocale = cache(async (): Promise<Locale> => {
  const [account, cookieStore, headerList] = await Promise.all([
    getAccountLocale(),
    cookies(),
    headers(),
  ]);
  return resolveLocale({
    account,
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerList.get("accept-language"),
  });
});
