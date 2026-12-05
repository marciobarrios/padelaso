import { useEffect, useRef } from "react";

// A group renamed in its settings, so the group screen under it shows the new
// name on the way back instead of the one it loaded.
const listeners = new Set<(groupId: string) => void>();

export function announceGroupChange(groupId: string) {
  for (const listener of listeners) listener(groupId);
}

/** Calls `onChange` each time this group's name or icon changes on this device. */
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
