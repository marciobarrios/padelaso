"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Whether the device has little memory, so it skips the player card's motion.
 * The browser rounds to a power of two, so 4 covers phones with up to about
 * 6 GB. Safari and Firefox don't say: those count as capable. True on the
 * server, so a low-end device never starts loading what it won't show.
 */
export function useLowEndDevice() {
  return useSyncExternalStore(
    subscribe,
    () => ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? Infinity) <= 4,
    () => true,
  );
}
