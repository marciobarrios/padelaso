import { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { dismissAdminHandoverNotice, hasAdminHandoverNotice } from "@padelaso/data/queries";
import { supabase } from "../auth/client";
import { Action, Card, useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";
import { inBackground, reportWriteFailure, settled } from "../writes/background";

/**
 * Tells someone the group is now theirs to run because its only admin deleted
 * their account (MAR-423), as on the web. Shown until closed, which is saved
 * with the account. On Inicio, and on the group's screen, which its
 * notification opens: there it's `aboveCover`, and makes up for the 22 points
 * the stats cover moves up.
 */
export function AdminHandoverNotice({ groupId, aboveCover = false }: { groupId: string; aboveCover?: boolean }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("groups");
  const [shown, setShown] = useState(false);
  // How many times it was closed: a read that started before the last one is out of date.
  const closes = useRef(0);

  // On every visit: it may have been closed on the other screen or device.
  useFocusEffect(
    useCallback(() => {
      if (!supabase) return;
      const client = supabase;
      let active = true;
      const before = closes.current;
      settled()
        .then(() => hasAdminHandoverNotice(client, groupId))
        // Unread, it stays as it was: the screen shows the rest.
        .then((has) => active && closes.current === before && setShown(has), () => {});
      return () => {
        active = false;
      };
    }, [groupId]),
  );

  if (!shown) return null;

  const close = () => {
    const client = supabase;
    if (!client) return;
    closes.current += 1;
    setShown(false);
    void inBackground(() => dismissAdminHandoverNotice(client, groupId)).catch(() => {
      setShown(true);
      reportWriteFailure();
    });
  };

  return (
    <View style={aboveCover && styles.aboveCover}>
      <Card>
        <View style={styles.top}>
          <View style={styles.copy}>
            <Text accessibilityRole="header" style={styles.title}>
              {t("adminHandover.title")}
            </Text>
            <Text style={[ui.body, ui.muted, styles.body]}>{t("adminHandover.body")}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("adminHandover.dismiss")}
            onPress={close}
            style={({ pressed }) => [styles.close, pressed && ui.pressed]}
          >
            <Svg width={22} height={22} viewBox="0 0 24 24">
              <Path d="M18 6 6 18M6 6l12 12" stroke={colors.text} strokeWidth={2.5} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </View>
        <Action outline label={t("settings")} onPress={() => router.push(`/groups/${groupId}/settings`)} />
      </Card>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    aboveCover: { marginBottom: 22 },
    top: { flexDirection: "row", alignItems: "flex-start", gap: theme.space.sm },
    copy: { flex: 1, gap: theme.space.xs },
    title: { color: colors.text, fontFamily: theme.font.heading, fontSize: 22, lineHeight: 28 },
    body: { fontSize: 14, lineHeight: 20 },
    close: { width: 44, height: 44, marginTop: -8, marginRight: -8, alignItems: "center", justifyContent: "center" },
  }),
);
