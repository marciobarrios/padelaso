import { useEffect, useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { secureStoreOptions, storageKey } from "../auth/client";
import { stopExploring } from "./sample-group";

// The group each user last picked on this device, kept in the keychain next to
// the session (no cookies on the phone). Keyed by user, so another account
// signing in on the same phone starts from its own groups.
const keyFor = (userId: string) => `${storageKey}.active-group.${userId}`;

/** Per user: the remembered group id, null for none. Absent until read. */
const remembered = new Map<string, string | null>();
const reading = new Set<string>();
const listeners = new Set<() => void>();
// Writes run in order, so the last pick is the one stored.
let writes: Promise<unknown> = Promise.resolve();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function read(userId: string) {
  if (remembered.has(userId) || reading.has(userId)) return;
  reading.add(userId);
  void writes
    .then(() => SecureStore.getItemAsync(keyFor(userId), secureStoreOptions))
    // An unreadable keychain only loses the choice: the first group shows.
    .catch(() => null)
    .then((id) => {
      reading.delete(userId);
      // A pick made while reading wins over what was stored.
      if (!remembered.has(userId)) remembered.set(userId, id);
      emit();
    });
}

/** The user's remembered group id: undefined until read, null for none. */
export function useRememberedGroup(userId: string | undefined): string | null | undefined {
  useEffect(() => {
    if (userId) read(userId);
  }, [userId]);
  return useSyncExternalStore(subscribe, () => (userId ? remembered.get(userId) : undefined));
}

/** Makes `groupId` the user's active group on this device. */
export function rememberGroup(userId: string, groupId: string) {
  // Inicio goes on to it, even when it was already the active one.
  stopExploring();
  if (remembered.get(userId) === groupId) return;
  remembered.set(userId, groupId);
  emit();
  writes = writes
    .then(() => SecureStore.setItemAsync(keyFor(userId), groupId, secureStoreOptions))
    // Not saved: it still holds until the app restarts.
    .catch(() => {});
}
