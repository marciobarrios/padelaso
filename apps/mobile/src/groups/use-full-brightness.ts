import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as Brightness from "expo-brightness";

const android = Platform.OS === "android";

// The brightness to go back to; null while it's untouched.
let before: number | null = null;
// One step at a time, so closing right after opening can't save the raised value as the one to restore.
let steps: Promise<void> = Promise.resolve();

const run = (step: () => Promise<void>) => {
  // Brightness is a help, not a need: a phone that refuses still shows the code.
  steps = steps.then(step).catch(() => {});
};

const raise = () =>
  run(async () => {
    // Also skipped when the code arrives after leaving the app; coming back raises it.
    if (before !== null || AppState.currentState !== "active") return;
    // Android restores the system's own, and reading it can fail with adaptive brightness.
    before = android ? 0 : await Brightness.getBrightnessAsync();
    await Brightness.setBrightnessAsync(1);
  });

const restore = () =>
  run(async () => {
    if (before === null) return;
    const value = before;
    before = null;
    // Android changes only this app's window, so it goes back to following the system.
    if (android) await Brightness.restoreSystemBrightnessAsync();
    else await Brightness.setBrightnessAsync(value);
  });

/**
 * The screen at full brightness while `on`, and as it was afterwards. iOS
 * changes the whole phone's brightness, so leaving the app restores it too.
 */
export function useFullBrightness(on: boolean) {
  useEffect(() => {
    if (!on) return;
    raise();
    const subscription = AppState.addEventListener("change", (state) => (state === "active" ? raise() : restore()));
    return () => {
      subscription.remove();
      restore();
    };
  }, [on]);
}
