import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { router } from "expo-router";
import { clearLastNotificationResponse, useLastNotificationResponse } from "expo-notifications";
import { useLocale, useTranslations } from "use-intl";
import { scheme } from "../auth/client";
import { sessionId } from "../auth/controller";
import { isSignedOut, useAuth } from "../auth/provider";
import { notificationPath } from "./destination";
import { readNotificationPermission, registerPhone, unregisterPhone, useNotificationPermission } from "./phone";

/**
 * Keeps this phone registered for notifications while someone is signed in, and
 * opens the ones they tap (MAR-818). Next to the navigator, which has to be
 * there to open a screen.
 */
export function PhoneNotifications() {
  const { state, controller } = useAuth();
  const locale = useLocale();
  const channelName = useTranslations("native.notifications")("title");
  const permission = useNotificationPermission();
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setReturns((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => void readNotificationPermission().catch(() => {}), [returns]);

  // The server keeps the phone with its session, and linking a provider starts a new one.
  const session = sessionId(state.session?.access_token);
  useEffect(() => {
    if (session && permission === "on") registerPhone(locale, channelName);
  }, [session, permission, locale, channelName, returns]);
  const signedOut = state.status === "signedOut";
  useEffect(() => {
    if (signedOut) unregisterPhone();
  }, [signedOut, returns]);

  // Also the one that opened the app. Same way as a link: kept until signed in, and opened by the account screen.
  const tapped = useLastNotificationResponse();
  useEffect(() => {
    if (!tapped || !controller) return;
    clearLastNotificationResponse();
    const path = notificationPath(tapped.notification.request.content.data);
    if (!path) return;
    void controller.handleUrl(`${scheme}:/${path}`);
    if (!isSignedOut()) router.navigate("/");
  }, [tapped, controller]);
  return null;
}
