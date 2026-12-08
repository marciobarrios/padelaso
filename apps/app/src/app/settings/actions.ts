"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { setMyLocalePreference } from "@padelaso/data/queries";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/i18n/locale";
import { ACTIVE_GROUP_COOKIE } from "@/lib/active-group-cookie";
import { deleteAccount } from "@/lib/delete-account";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { parseLanguageChoice, type LanguageSaveState } from "./language-choice";

/**
 * Saves the language picked in settings to the account (MAR-324) and mirrors
 * it in the `NEXT_LOCALE` cookie, so signed-out pages keep it. Setting the
 * cookie re-renders the page in the new language and drops the pages the
 * browser cached in the old one.
 */
export async function saveLanguage(
  _previous: LanguageSaveState,
  formData: FormData,
): Promise<LanguageSaveState> {
  const locale = parseLanguageChoice(formData.get("locale"));
  if (locale === undefined) return "failed";

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "failed";

  try {
    await setMyLocalePreference(supabase, locale);
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "save-language" } });
    return "failed";
  }

  // Automático clears the cookie: the browser's language decides again.
  (await cookies()).set(LOCALE_COOKIE, locale ?? "", {
    path: "/",
    maxAge: locale ? LOCALE_COOKIE_MAX_AGE : 0,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return "saved";
}

/**
 * Deletes the signed-in account (MAR-409) and leaves the browser signed out
 * on the login page. Auth ends the account's other sessions.
 */
export async function deleteMyAccount(_previous: "failed" | null): Promise<"failed"> {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  try {
    await deleteAccount(user.id);
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "delete-account" } });
    return "failed";
  }

  // The session is gone on the server; this clears its cookies here.
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(ACTIVE_GROUP_COOKIE);
  redirect("/login");
}
