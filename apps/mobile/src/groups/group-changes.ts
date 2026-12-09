import { useEffect, useRef } from "react";

// A group renamed or left in its settings, or a player added or edited, so the
// screens under it read again on the way back instead of showing what they loaded.
const listeners = new Set<(groupId: string) => void>();

export function announceGroupChange(groupId: string) {
  for (const listener of listeners) listener(groupId);
}

/** Calls `onChange` each time this group, or one of its players, changes on this device. */
export function useGroupChange(groupId: string, onChange: () => void) {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    const listener = (changed: string) => {
      if (changed === groupId) latest.current();
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [groupId]);
}
