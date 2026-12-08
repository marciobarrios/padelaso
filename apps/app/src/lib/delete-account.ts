import { createAdminSupabaseClient } from "@/lib/supabase-admin";

/**
 * Deletes an account (MAR-409). First the database hands over or deletes the
 * groups that depend on it (prepare_account_deletion), then Auth deletes the
 * user, which ends every session and cascades to the profile, preferences,
 * memberships, OAuth grants and score tokens. The player stays, unlinked.
 *
 * The caller must already have authenticated `userId` as the person asking.
 * If Auth fails after the first step, trying again is safe: the groups are
 * already settled and the step finds nothing left to do.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const admin = createAdminSupabaseClient();
  const prepared = await admin.rpc("prepare_account_deletion", { p_user_id: userId });
  if (prepared.error) throw prepared.error;
  const deleted = await admin.auth.admin.deleteUser(userId);
  if (deleted.error) throw deleted.error;
}
