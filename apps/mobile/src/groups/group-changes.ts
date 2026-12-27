import { useCallback, useEffect, useRef } from "react";
import { useFocusEffect, useNavigation } from "expo-router";

// A group renamed or left in its settings, a player added or edited, a match
// recorded, scored, corrected, finished, deleted or voted on, or a highlight added or removed,
// so the screens under it read again on the way back instead of showing what they loaded.
const listeners = new Set<(groupId: string) => void>();

export function announceGroupChange(groupId: string, except?: (groupId: string) => void) {
  for (const listener of listeners) if (listener !== except) listener(groupId);
}

const leftListeners = new Set<(groupId: string) => void>();

/** The person left or deleted this group: Home, which stays loaded under other screens, must not show it again. */
export function announceGroupLeft(groupId: string) {
  for (const listener of leftListeners) listener(groupId);
  announceGroupChange(groupId);
}

/** Calls `onLeft` right away, even while another screen covers this one. It must be a stable function. */
export function useGroupLeft(onLeft: (groupId: string) => void) {
  useEffect(() => {
    leftListeners.add(onLeft);
    return () => {
      leftListeners.delete(onLeft);
    };
  }, [onLeft]);
}

/**
 * Calls `onChange` each time this group, or one of its players, changes on this
 * device: right away while the screen shows, otherwise once when the user returns
 * to it, so screens covered by the one that made the change don't read meanwhile
 * (MAR-416). Returns an announce for changes this screen makes and already shows:
 * every other screen reads again, this one doesn't (MAR-616).
 *
 * `null` while the screen is still reading which group it shows: any group's
 * change counts, as that read may have missed it (MAR-574).
 */
export function useGroupChange(groupId: string | null, onChange: () => void) {
  const latest = useRef(onChange);
  const stale = useRef(false);
  const own = useRef<((groupId: string) => void) | undefined>(undefined);
  const navigation = useNavigation();
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    const listener = (changed: string) => {
      if (groupId !== null && changed !== groupId) return;
      if (navigation.isFocused()) latest.current();
      else stale.current = true;
    };
    own.current = listener;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [groupId, navigation]);
  useFocusEffect(
    useCallback(() => {
      if (!stale.current) return;
      stale.current = false;
      latest.current();
    }, []),
  );
  return useCallback((changed: string) => announceGroupChange(changed, own.current), []);
}
