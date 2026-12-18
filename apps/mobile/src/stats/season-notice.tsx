import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useTranslations } from "use-intl";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import { secureStoreOptions, storageKey } from "../auth/client";
import { Icon } from "../components/icon";
import { useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";

/**
 * Temporada's one-time notices, with the web's rules (apps/app/src/lib/season-notices.ts):
 * - "retroactive": the group has seasons worked out after they ended.
 * - "reenabled": this viewer saw seasons switched off, and now they are on.
 *
 * Each shows once per viewer and group on this phone. Showing one counts as seeing it.
 */
type Notice = "retroactive" | "reenabled";

const seen = {
  get: (key: string) => SecureStore.getItemAsync(key, secureStoreOptions),
  set: (key: string) => SecureStore.setItemAsync(key, "1", secureStoreOptions),
  clear: (key: string) => SecureStore.deleteItemAsync(key, secureStoreOptions),
};

/** Records what `seasons` shows this viewer and returns the notice to show now, if any. */
async function takeNotice(userId: string, { groupId, seasonsEnabled, seasons }: GroupSeasons): Promise<Notice | null> {
  const key = (name: Notice | "disabled") => `${storageKey}.season-notice.${name}.${userId}.${groupId}`;
  if (!seasonsEnabled) {
    // After the first «vuelven a estar activas», later switches show nothing.
    if (!(await seen.get(key("reenabled")))) await seen.set(key("disabled"));
    return null;
  }
  if (await seen.get(key("disabled"))) {
    await seen.clear(key("disabled"));
    await seen.set(key("reenabled"));
    // This notice already explains the recalculated seasons.
    await seen.set(key("retroactive"));
    return "reenabled";
  }
  if (seasons.some((season) => season.backfilledAt !== null) && !(await seen.get(key("retroactive")))) {
    await seen.set(key("retroactive"));
    return "retroactive";
  }
  return null;
}

// One at a time, so a refresh during the first read can't show a notice twice.
let queue: Promise<unknown> = Promise.resolve();

/** `visible`: Temporada is on screen. Only then does a notice count as seen; seasons seen off count anywhere in Stats. */
export function useSeasonNotice(userId: string | undefined, seasons: GroupSeasons, visible: boolean) {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (!userId || (seasons.seasonsEnabled && !visible)) return;
    queue = queue
      .then(() => takeNotice(userId, seasons))
      .then((next) => next && setNotice(next))
      // An unreadable keychain only means the notice may show another time.
      .catch(() => {});
  }, [userId, seasons, visible]);
  return { notice: seasons.seasonsEnabled && visible ? notice : null, dismiss: () => setNotice(null) };
}

export function SeasonNotice({ groupId, notice, onDismiss }: { groupId: string; notice: Notice; onDismiss: () => void }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("seasons.notices");
  return (
    <View style={styles.box}>
      <View style={styles.text}>
        <Text style={styles.body}>{t(notice)}</Text>
        {notice === "retroactive" && (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push({ pathname: "/groups/[id]/hall-of-fame", params: { id: groupId } })}
            style={({ pressed }) => [styles.link, pressed && ui.pressed]}
          >
            <Text style={styles.linkText}>{t("viewHistory")}</Text>
          </Pressable>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("dismiss")}
        onPress={onDismiss}
        style={({ pressed }) => [styles.close, pressed && ui.pressed]}
      >
        <Icon name="x" color={colors.muted} size={16} />
      </Pressable>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    box: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.accent,
      borderRadius: theme.radius,
      backgroundColor: colors.tint,
    },
    text: { flex: 1, minWidth: 0 },
    body: { color: colors.text, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
    link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
    linkText: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 14 },
    close: { width: 44, height: 44, marginTop: -10, marginRight: -10, alignItems: "center", justifyContent: "center" },
  }),
);
