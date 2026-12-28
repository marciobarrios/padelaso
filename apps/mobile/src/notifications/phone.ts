import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { requireNativeModule } from "expo";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import type { Locale } from "@padelaso/i18n";
import { registerNotificationDevice } from "@padelaso/data/queries";
import { supabase } from "../auth/client";
import { reportError } from "../diagnostics/crash-reports";
import { isOffline } from "./offline";

// Expo's push service needs the build's Expo project (EAS_PROJECT_ID, RELEASE.md).
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;

// With the app open, a notification shows without a sound: they may be scoring a match.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** `ask`: the system can still show its question. `blocked`: only the phone's settings can turn them on. */
export type NotificationPermission = "on" | "ask" | "blocked";

let permission: NotificationPermission | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function keep({ status, canAskAgain }: Notifications.NotificationPermissionsStatus) {
  permission = status === "granted" ? "on" : canAskAgain ? "ask" : "blocked";
  for (const listener of listeners) listener();
}

/** Whether this phone lets Padelaso notify: undefined until read, or in a build that can't receive any. */
export function useNotificationPermission() {
  return useSyncExternalStore(subscribe, () => permission);
}

/** Reads the permission again: it can change in the phone's settings. */
export async function readNotificationPermission() {
  if (projectId) keep(await Notifications.getPermissionsAsync());
}

/** Shows the system's question. `channelName` is what Android's settings call these notifications. */
export async function askForNotifications(channelName: string) {
  await nameChannel(channelName);
  keep(await Notifications.requestPermissionsAsync());
}

/** Android 13 only asks once the app has a channel. Expo sends to «default». */
async function nameChannel(name: string) {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", {
    name,
    importance: AndroidImportance.DEFAULT,
  });
}

// One after another, so signing out and straight in again ends up registered.
let last: Promise<void> = Promise.resolve();
function inOrder(task: () => Promise<void>) {
  last = last.then(task).catch((error: unknown) => {
    // Tried again on the next return to the app. The device log is what a real-phone check reads.
    const code = (error as { code?: string } | null)?.code;
    console.warn("[notifications] couldn't register or unregister this phone", code);
    if (!isOffline(error)) reportError(error, code);
  });
}

/** Stores this phone in the signed-in account, with the language the app is showing. */
export function registerPhone(locale: Locale, channelName: string) {
  inOrder(async () => {
    if (!supabase || !projectId) return;
    await nameChannel(channelName);
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await registerNotificationDevice(supabase, { token, platform: Platform.OS === "ios" ? "ios" : "android", locale });
  });
}

/**
 * Or Expo would register the phone again on the next launch, and learn its next
 * token on its own. The library's own way stores null, which throws on iOS
 * (expo-notifications 58.1.8), but first it cancels a token update still being
 * sent. So call it, then store an empty registration: it reads as not enabled.
 */
async function stopAutoRegistration() {
  await Notifications.setAutoServerRegistrationEnabledAsync(false).catch(() => {});
  await requireNativeModule<{ setRegistrationInfoAsync(info: string): Promise<void> }>(
    "NotificationsServerRegistrationModule",
  ).setRegistrationInfoAsync("{}");
}

/**
 * Signed out: the server forgets this phone with the session, but offline it
 * can't be told, so the phone also stops accepting notifications by itself.
 */
export function unregisterPhone() {
  inOrder(async () => {
    if (!projectId) return;
    await Notifications.dismissAllNotificationsAsync();
    try {
      await stopAutoRegistration();
    } finally {
      await Notifications.unregisterForNotificationsAsync();
    }
  });
}
