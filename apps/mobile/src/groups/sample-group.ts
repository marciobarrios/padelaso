import { useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getMemberGroup, getMemberGroupSettings } from "@padelaso/data/queries";
import { isSampleGroup, SAMPLE_GROUP_ID } from "@padelaso/domain/groups";

// Whether Inicio shows the sample group instead of the person's own (MAR-834). Only in memory: chosen on the
// sign-in screen it lasts through signing in, and it ends on leaving it, opening an own group or signing out.
let exploring = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (exploring === next) return;
  exploring = next;
  for (const listener of listeners) listener();
}

export const startExploring = () => set(true);
export const stopExploring = () => set(false);

let account: string | undefined;

/**
 * Ends it when that account signs out, so the next one on this phone starts from its own groups. Kept here, not in
 * a component: Android draws the whole app again when the text size changes, and that isn't signing out.
 */
export function stopExploringForOthers(userId: string | undefined) {
  if (account && account !== userId) stopExploring();
  account = userId;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useExploring = () => useSyncExternalStore(subscribe, () => exploring);

/**
 * The sample group has no members, so its row in `groups` can't be read: these are its settings. Its name is
 * translated, and the tabs' header writes it.
 */
export const SAMPLE_GROUP = { id: SAMPLE_GROUP_ID, name: "", emoji: "🎾", timezone: "Europe/Madrid", seasonsEnabled: true };

/** The group, for its members, or the sample; null otherwise. */
export const readGroup = (client: SupabaseClient, id: string) =>
  isSampleGroup(id) ? Promise.resolve(SAMPLE_GROUP) : getMemberGroup(client, id);

/** `readGroup` with the group's season settings. */
export const readGroupSettings = (client: SupabaseClient, id: string) =>
  isSampleGroup(id) ? Promise.resolve(SAMPLE_GROUP) : getMemberGroupSettings(client, id);
