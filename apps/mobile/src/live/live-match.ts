import { useEffect, useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { secureStoreOptions, storageKey } from "../auth/client";
import { parseLiveMatch, serializeLiveMatch, type LiveMatch } from "./live-match-target";

export { isForLiveMatch, scoringTarget, type LiveMatch, type ScoringTarget } from "./live-match-target";

/*
 * The live match: the one match each user chose on this device to score from
 * the phone (MAR-51) and to hand to the Watch (MAR-52). Only the user changes
 * it, with `chooseLiveMatch` or `clearLiveMatch`: switching group, opening
 * another match, or the match finishing or being deleted never does. Kept in
 * the keychain next to the session and keyed by user, so another account on
 * the same phone starts with none.
 *
 * Read it with `useLiveMatch` on screens and `readLiveMatch` elsewhere. A
 * scoring command takes its `ScoringTarget` (`scoringTarget`) when the user
 * acts and keeps it: it never reads the live match again when it's sent.
 */
const keyFor = (userId: string) => `${storageKey}.live-match.${userId}`;

/** Per user: the live match, null for none. Absent until read. */
const chosen = new Map<string, LiveMatch | null>();
const reading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
// Writes run in order, so the last choice is the one stored.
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

function read(userId: string): Promise<void> {
  if (chosen.has(userId)) return Promise.resolve();
  const inFlight = reading.get(userId);
  if (inFlight) return inFlight;
  const done = writes
    .then(() => SecureStore.getItemAsync(keyFor(userId), secureStoreOptions))
    // An unreadable keychain only loses the choice: the user picks again.
    .catch(() => null)
    .then((raw) => {
      reading.delete(userId);
      // A choice made while reading wins over what was stored.
      if (!chosen.has(userId)) chosen.set(userId, parseLiveMatch(raw));
      emit();
    });
  reading.set(userId, done);
  return done;
}

function store(userId: string, live: LiveMatch | null) {
  chosen.set(userId, live);
  emit();
  writes = writes
    .then(() =>
      live
        ? SecureStore.setItemAsync(keyFor(userId), serializeLiveMatch(live), secureStoreOptions)
        : SecureStore.deleteItemAsync(keyFor(userId), secureStoreOptions),
    )
    // Not saved: it still holds until the app restarts.
    .catch(() => {});
}

/** The user's live match: undefined until read, null for none. */
export function useLiveMatch(userId: string | undefined): LiveMatch | null | undefined {
  useEffect(() => {
    if (userId) void read(userId);
  }, [userId]);
  return useSyncExternalStore(subscribe, () => (userId ? chosen.get(userId) : undefined));
}

/** The user's live match, null for none, for code outside a screen. */
export async function readLiveMatch(userId: string): Promise<LiveMatch | null> {
  await read(userId);
  return chosen.get(userId) ?? null;
}

/** Makes this match the user's live match on this device. Only on the user's own tap. */
export function chooseLiveMatch(userId: string, live: LiveMatch) {
  const current = chosen.get(userId);
  if (current?.matchId === live.matchId && current.groupId === live.groupId) return;
  store(userId, { matchId: live.matchId, groupId: live.groupId });
}

/**
 * Leaves the user without a live match, only while `matchId` is still the
 * live one: a screen showing an older choice can't clear a newer one.
 */
export function clearLiveMatch(userId: string, matchId: string) {
  if (chosen.get(userId)?.matchId !== matchId) return;
  store(userId, null);
}
