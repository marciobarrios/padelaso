import { useCallback, useSyncExternalStore } from "react";
import { getCalendars } from "expo-localization";
import { TIME_ZONE } from "@padelaso/i18n";

export const MATCH_DAY = { weekday: "long", day: "numeric", month: "long" } as const;
export const MATCH_TIME = { hour: "numeric", minute: "2-digit" } as const;

/** This phone's time zone, for the times of the group's scheduled matches. */
export const phoneTimeZone = () => getCalendars()[0]?.timeZone ?? TIME_ZONE;

/** Dates inside a language's sentence start in lower case; on their own line they start in upper case. */
export const sentenceStart = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/** Whether `startsAt` (ISO) has come; turns true on its own while on screen. */
export function useHasStarted(startsAt: string) {
  const start = Date.parse(startsAt);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const wait = start - Date.now();
      // Longer waits overflow setTimeout, which would fire at once.
      if (wait <= 0 || wait >= 2 ** 31) return () => {};
      const timer = setTimeout(onChange, wait);
      return () => clearTimeout(timer);
    },
    [start],
  );
  return useSyncExternalStore(subscribe, () => Date.now() >= start);
}
