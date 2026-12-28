import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, Switch, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useTranslations } from "use-intl";
import { listNotificationMutes, setNotificationMuted } from "@padelaso/data/queries";
import type { NotificationKind } from "@padelaso/data/contracts";
import { supabase } from "../auth/client";
import { Action, Body, ErrorText, Section, WholeBody } from "../components/ui";
import { theme, useColors } from "../theme";
import { inBackground, reportWriteFailure, settled } from "../writes/background";
import { askForNotifications, useNotificationPermission } from "./phone";

/** The kinds the server sends today, in the order settings show them. */
const kinds = [
  "match_recorded",
  "voting_open",
  "scheduled_match_signup",
  "scheduled_match_full",
  "scheduled_match_reminder",
  "season_closing",
  "season_closed",
  "season_overtaken",
  "friend_joined",
  "admin_handover",
] as const satisfies readonly NotificationKind[];

/**
 * «Notificaciones» in settings (MAR-818): what the person hears about in the
 * group they're in, saved in their account, and whether this phone lets
 * Padelaso notify at all.
 */
export function NotificationSettings({ groupId }: { groupId: string }) {
  const colors = useColors();
  const t = useTranslations("native.notifications");
  const language = useTranslations("settings.language");
  const common = useTranslations("common");
  const permission = useNotificationPermission();
  const [muted, setMuted] = useState<readonly NotificationKind[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Only the latest read counts, and a change makes earlier ones stale.
  const latest = useRef(0);

  const read = useCallback(() => {
    if (!supabase) return;
    const client = supabase;
    const request = ++latest.current;
    settled()
      .then(() => listNotificationMutes(client, groupId))
      .then(
        (kinds) => {
          if (request !== latest.current) return;
          setMuted(kinds);
          setFailed(false);
        },
        () => {
          if (request === latest.current) setFailed(true);
        },
      );
  }, [groupId]);
  // Changed on another phone meanwhile: read again on the way back.
  useFocusEffect(read);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") read();
    });
    return () => subscription.remove();
  }, [read]);

  function turn(kind: NotificationKind, on: boolean) {
    const client = supabase;
    if (!client) return;
    latest.current++;
    const show = (shownOn: boolean) =>
      setMuted((current) => current && [...current.filter((item) => item !== kind), ...(shownOn ? [] : [kind])]);
    show(on);
    void inBackground(() => setNotificationMuted(client, groupId, kind, !on))
      .catch(() => {
        show(!on);
        reportWriteFailure();
      })
      .then(read);
  }

  return (
    <Section title={t("title")}>
      {permission === "ask" && (
        <>
          <Body>{t("off")}</Body>
          <Action label={t("turnOn")} onPress={() => void askForNotifications(t("title")).catch(() => {})} />
        </>
      )}
      {permission === "blocked" && (
        <>
          <Body>{t("blocked")}</Body>
          <Action label={language("systemSettings")} onPress={() => void Linking.openSettings()} />
        </>
      )}
      <WholeBody muted label={t("hint")} />
      {!muted && failed ? (
        <>
          <ErrorText>{t("loadFailed")}</ErrorText>
          <Action outline label={common("retry")} onPress={read} />
        </>
      ) : (
        <View>
          {kinds.map((kind) => (
            <View key={kind} style={styles.row}>
              <View style={styles.label}>
                <Body>{t(`kinds.${kind}`)}</Body>
              </View>
              {muted && (
                <Switch
                  // React Native aligns it to the top on iOS.
                  style={styles.switch}
                  accessibilityLabel={t(`kinds.${kind}`)}
                  value={!muted.includes(kind)}
                  onValueChange={(on) => turn(kind, on)}
                  trackColor={{ true: colors.accent }}
                  // Android's own is green; iOS's is white, lost on the dark mode accent.
                  thumbColor={Platform.OS === "android" || !muted.includes(kind) ? colors.onAccent : undefined}
                />
              )}
            </View>
          ))}
        </View>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: theme.space.md, minHeight: 52 },
  label: { flex: 1 },
  switch: { alignSelf: "center" },
});
