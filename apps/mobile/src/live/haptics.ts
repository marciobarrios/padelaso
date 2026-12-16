import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

// Both platforms follow the phone's own switch: iOS's feedback generators stay quiet with
// System Haptics off, and Android's view haptics with Touch feedback off. Android's Vibrator
// ignores that switch, so it's never used (app.config.ts blocks its VIBRATE permission).
// A build without the module or a phone without haptics stays quiet; a tap never waits on it.

/** A light tap, for + and − in the scorer (MAR-573). */
export function tapFeedback() {
  play(() =>
    Platform.OS === "android"
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key)
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  );
}

/** The error pattern, for when the scorer stops on a problem (MAR-573). */
export function errorFeedback() {
  play(() =>
    Platform.OS === "android"
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject)
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  );
}

function play(feedback: () => Promise<void>) {
  feedback().catch(() => {});
}
