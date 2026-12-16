"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import { setMyLocalePreference } from "@padelaso/data/queries";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/i18n/locale";
import { deleteAccount } from "@/lib/delete-account";
import { logToPostHog } from "@/lib/posthog-logs";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { parseLanguageChoice, type LanguageSaveState } from "./language-choice";

export type DeleteAccountState = "idle" | "failed" | "groupsChanged" | "deleted";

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
 * Deletes the signed-in account (MAR-409). Auth ends every session. The page
 * then signs the browser out: clearing the cookies here instead would
 * re-render settings and leave the login page before the browser's client,
 * which still holds the session, knows it's gone.
 */
export async function deleteMyAccount(
  _previous: DeleteAccountState,
  formData: FormData,
): Promise<DeleteAccountState> {
  const confirmedGroupIds = formData.getAll("group").filter((id): id is string => typeof id === "string");
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "failed";

  try {
    const result = await deleteAccount(user.id, confirmedGroupIds);
    logToPostHog("Account deletion finished", {
      posthogDistinctId: user.id,
      operation: "delete-account",
      result,
    });
    // Reload settings so the dialog lists the groups that would go now.
    if (result === "groupsChanged") refresh();
    return result;
  } catch (error) {
    logToPostHog(
      "Account deletion failed",
      { posthogDistinctId: user.id, operation: "delete-account" },
      "error",
    );
    Sentry.captureException(error, { tags: { operation: "delete-account" } });
    return "failed";
  }
}
