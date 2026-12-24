import type { SupabaseClient } from "@supabase/supabase-js";
import { getWrappedSnapshot, storeWrappedSnapshot } from "@padelaso/data/queries";
import { fromWrappedSnapshot, getWrappedEdition, takeWrappedSnapshot, type WrappedInput } from "@padelaso/domain/wrapped";
import { createAdminSupabaseClient } from "./supabase-admin";

/**
 * The input a group's Wrapped is computed from (MAR-498). During the year it's
 * `live`, as read. From 1 January the final edition comes from the group's
 * snapshot, stored on its first read, so a set corrected or deleted later
 * doesn't change it; names, opt-outs and `now` stay `live`'s.
 *
 * `client` acts as the member and `live` must come from it (RLS): that's what
 * makes the member's data the group's snapshot. Every reader of a Wrapped (the
 * story, the share images) goes through here, so they all show the same one.
 */
export async function frozenWrappedInput(client: SupabaseClient, groupId: string, live: WrappedInput): Promise<WrappedInput> {
  if (getWrappedEdition(live.year, live.timeZone, live.now) === "live") return live;
  let snapshot = await getWrappedSnapshot(client, groupId, live.year);
  if (!snapshot) {
    // Members can't write it: the service role stores it once, and the first one stored wins.
    const admin = createAdminSupabaseClient();
    await storeWrappedSnapshot(admin, groupId, takeWrappedSnapshot(live));
    // Not with `client`: Next answers a GET repeated in one render with its
    // first response, which found no snapshot. The member's own reads gave `live`.
    snapshot = await getWrappedSnapshot(admin, groupId, live.year);
    if (!snapshot) throw new Error(`The ${live.year} Wrapped snapshot was stored but can't be read`);
  }
  return fromWrappedSnapshot(snapshot, live);
}
