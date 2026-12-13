import { useCallback, useEffect, useRef } from "react";
import { useFocusEffect, useNavigation } from "expo-router";

// A group renamed or left in its settings, or a player added or edited, so the
// screens under it read again on the way back instead of showing what they loaded.
const listeners = new Set<(groupId: string) => void>();

export function announceGroupChange(groupId: string) {
  for (const listener of listeners) listener(groupId);
}

/**
 * Calls `onChange` each time this group, or one of its players, changes on this
 * device: right away while the screen shows, otherwise once when the user returns
 * to it, so screens covered by the one that made the change don't read meanwhile
 * (MAR-416).
 */
export function useGroupChange(groupId: string, onChange: () => void) {
  const latest = useRef(onChange);
  const stale = useRef(false);
  const navigation = useNavigation();
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    stale.current = false;
    const listener = (changed: string) => {
      if (changed !== groupId) return;
      if (navigation.isFocused()) latest.current();
      else stale.current = true;
    };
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
}
