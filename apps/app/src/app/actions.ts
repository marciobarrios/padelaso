"use server";

import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { dismissAdminHandoverNotice, isUuid } from "@padelaso/data/queries";
import { createServerSupabaseClient } from "@/lib/supabase-server";

/** Closes the new admin's notice about the group for good (MAR-423). False when it couldn't be saved. */
export async function closeAdminHandoverNotice(groupId: string): Promise<boolean> {
  if (!isUuid(groupId)) return false;
  try {
    // The database only closes the caller's own, and refuses signed-out callers.
    await dismissAdminHandoverNotice(await createServerSupabaseClient(), groupId);
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "admin-handover-notice" } });
    return false;
  }
  revalidatePath("/");
  return true;
}
