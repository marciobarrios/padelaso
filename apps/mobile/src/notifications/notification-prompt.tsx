import { useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { useTranslations } from "use-intl";
import { secureStoreOptions, storageKey } from "../auth/client";
import { Action, Body, Card, Heading } from "../components/ui";
import { askForNotifications, useNotificationPermission } from "./phone";

// Hidden for good once dismissed, on this phone: settings can still turn them on.
const dismissedKey = `${storageKey}.notification-prompt-dismissed`;

/**
 * Inicio's «¿Te avisamos?» card (MAR-818). The system asks only once, so it
 * waits for someone who says yes here first. Hidden until the permission and
 * the keychain have been read, so it never flashes.
 */
export function NotificationPrompt() {
  const t = useTranslations("native.notifications");
  const permission = useNotificationPermission();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(dismissedKey, secureStoreOptions)
      // An unreadable keychain shows the card: it can still be dismissed.
      .catch(() => null)
      .then((stored) => active && setDismissed(stored === "1"));
    return () => {
      active = false;
    };
  }, []);
  if (permission !== "ask" || dismissed) return null;
  return (
    <Card>
      <Heading>{t("prompt.title")}</Heading>
      <Body muted>{t("prompt.body")}</Body>
      <Action label={t("turnOn")} onPress={() => void askForNotifications(t("title")).catch(() => {})} />
      <Action
        outline
        label={t("prompt.notNow")}
        onPress={() => {
          setDismissed(true);
          void SecureStore.setItemAsync(dismissedKey, "1", secureStoreOptions).catch(() => {});
        }}
      />
    </Card>
  );
}
