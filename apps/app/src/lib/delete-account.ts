import { createAdminSupabaseClient } from "@/lib/supabase-admin";

/**
 * Deletes an account (MAR-409). First the database hands over or deletes the
 * groups that depend on it (prepare_account_deletion), then Auth deletes the
 * user, which ends every session and cascades to the profile, preferences,
 * memberships, OAuth grants and score tokens. The player stays, unlinked.
 *
 * `confirmedGroupIds` are the groups the person was told would be deleted;
 * if the account is now the only member of another group, nothing changes.
 * The caller must already have authenticated `userId` as the person asking.
 * If Auth fails after the first step, trying again is safe: the groups are
 * already settled and the step finds nothing left to do.
 */
export async function deleteAccount(userId: string, confirmedGroupIds: string[]): Promise<"deleted" | "groupsChanged"> {
  const admin = createAdminSupabaseClient();
  const prepared = await admin.rpc("prepare_account_deletion", {
    p_user_id: userId,
    p_confirmed_group_ids: confirmedGroupIds,
  });
  // Another group would be deleted than the ones the person confirmed.
  if (prepared.error?.code === "P0409") return "groupsChanged";
  if (prepared.error) throw prepared.error;
  let deleted = await admin.auth.admin.deleteUser(userId);
  // Accounts deleted at the same moment can deadlock in the database (MAR-444).
  // Auth reports that, like any database failure, as 500 unexpected_failure,
  // and rolls the delete back, so try once more.
  if (deleted.error?.status === 500 && deleted.error.code === "unexpected_failure") {
    deleted = await admin.auth.admin.deleteUser(userId);
  }
  if (deleted.error) throw deleted.error;
  return "deleted";
}
