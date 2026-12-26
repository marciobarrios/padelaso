"use client";

import { useCallback, useSyncExternalStore } from "react";

const never = () => () => {};

/** The viewer's time zone; the group's on the server, which can't know it. */
export function useViewerTimeZone(groupTimeZone: string) {
  return useSyncExternalStore(
    never,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || groupTimeZone,
    () => groupTimeZone,
  );
}

/** Whether `startsAt` (ISO) has come; turns true on its own while on screen. */
export function useHasStarted(startsAt: string | undefined) {
  const start = startsAt ? Date.parse(startsAt) : Infinity;
  const subscribe = useCallback((onChange: () => void) => {
    const wait = start - Date.now();
    // Longer waits overflow setTimeout, which would fire at once.
    if (wait <= 0 || wait >= 2 ** 31) return () => {};
    const timer = setTimeout(onChange, wait);
    return () => clearTimeout(timer);
  }, [start]);
  const hasStarted = () => Date.now() >= start;
  return useSyncExternalStore(subscribe, hasStarted, hasStarted);
}
