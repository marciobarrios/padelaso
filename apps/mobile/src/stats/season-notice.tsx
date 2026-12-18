import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useIsFocused } from "expo-router";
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

const noticeKey = (name: Notice | "disabled", userId: string, groupId: string) =>
  `${storageKey}.season-notice.${name}.${userId}.${groupId}`;

/** The notice to show this viewer now, if any. */
async function nextNotice(userId: string, { groupId, seasons }: GroupSeasons): Promise<Notice | null> {
  if (await seen.get(noticeKey("disabled", userId, groupId))) return "reenabled";
  if (!seasons.some((season) => season.backfilledAt !== null)) return null;
  return (await seen.get(noticeKey("retroactive", userId, groupId))) ? null : "retroactive";
}

async function markSeen(notice: Notice, userId: string, groupId: string) {
  // «Vuelven a estar activas» already explains the recalculated seasons.
  await seen.set(noticeKey("retroactive", userId, groupId));
  if (notice === "retroactive") return;
  await seen.set(noticeKey("reenabled", userId, groupId));
  await seen.clear(noticeKey("disabled", userId, groupId));
}

async function noteSeasonsOff(userId: string, groupId: string) {
  // After the first «vuelven a estar activas», later switches show nothing.
  if (!(await seen.get(noticeKey("reenabled", userId, groupId)))) await seen.set(noticeKey("disabled", userId, groupId));
}

// One at a time, so a refresh during the first read can't show a notice twice.
let queue: Promise<unknown> = Promise.resolve();

/** `visible`: Temporada is the part shown. Only then, on the screen in front, does a notice count as seen; seasons seen off count anywhere in Stats. */
export function useSeasonNotice(userId: string | undefined, seasons: GroupSeasons, visible: boolean) {
  const showing = useIsFocused() && visible;
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (!userId || (seasons.seasonsEnabled && !showing)) return;
    let left = false;
    queue = queue
      .then(async () => {
        if (!seasons.seasonsEnabled) return noteSeasonsOff(userId, seasons.groupId);
        const next = await nextNotice(userId, seasons);
        // Left Temporada while reading: it shows another time.
        if (!next || left) return;
        setNotice(next);
        await markSeen(next, userId, seasons.groupId);
      })
      // An unreadable keychain only means the notice may show another time.
      .catch(() => {});
    return () => {
      left = true;
    };
  }, [userId, seasons, showing]);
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
