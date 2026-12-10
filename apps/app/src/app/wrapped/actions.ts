"use server";

import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { setWrappedBannerDismissed, setWrappedOptOut } from "@padelaso/data/queries";
import { FIRST_WRAPPED_YEAR } from "@padelaso/domain/wrapped-display";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export type WrappedChoiceState = "idle" | "saved" | "failed";

/** Home (prefetched) and Settings read these choices: drop their cached pages. */
function revalidateWrappedChoices() {
  revalidatePath("/");
  revalidatePath("/settings");
}

const parseYear = (value: unknown) => {
  const year = Number(value);
  return Number.isInteger(year) && year >= FIRST_WRAPPED_YEAR && year <= 2100 ? year : null;
};

/**
 * Closes the Wrapped banner on Home for good (`dismissed=1`), or shows it
 * again from Settings (`dismissed=0`). Saved with the account (MAR-496), so
 * it holds after a reload and on every device.
 */
export async function saveWrappedBanner(_previous: WrappedChoiceState, formData: FormData): Promise<WrappedChoiceState> {
  const year = parseYear(formData.get("year"));
  const dismissed = formData.get("dismissed");
  if (year === null || (dismissed !== "1" && dismissed !== "0")) return "failed";
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "failed";
  try {
    await setWrappedBannerDismissed(supabase, year, dismissed === "1");
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "wrapped-banner" } });
    return "failed";
  }
  revalidateWrappedChoices();
  return "saved";
}

/**
 * Whether the user's own player is named in the group's Wrapped slides
 * (`named=1`) or not (`named=0`). RLS refuses any player but the caller's.
 */
export async function saveWrappedNaming(_previous: WrappedChoiceState, formData: FormData): Promise<WrappedChoiceState> {
  const groupId = formData.get("groupId");
  const playerId = formData.get("playerId");
  const named = formData.get("named");
  if (typeof groupId !== "string" || typeof playerId !== "string" || (named !== "1" && named !== "0")) return "failed";
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "failed";
  try {
    await setWrappedOptOut(supabase, { groupId, playerId, optedOut: named === "0" });
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "wrapped-opt-out" } });
    return "failed";
  }
  revalidateWrappedChoices();
  return "saved";
}
