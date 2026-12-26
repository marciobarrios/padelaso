import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";
import { router, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useAuth } from "../auth/provider";
import { Action } from "../components/ui";
import { discardFailedSave, useRecoverableSave } from "../matches/unsaved-matches";
import { theme, themedStyles } from "../theme";
import { onWriteFailure, type FailureNotice } from "./background";

/** Over every screen when a background write fails (./background): what happened, or the way back to a match that wasn't saved. */
export function WriteFailureNotice() {
  const userId = useAuth().state.session?.user.id;
  const failed = useRecoverableSave(userId);
  const pathname = usePathname();
  // The match's own screen goes back to the form by itself, and the scorer's buttons stay clear.
  const offered = failed && pathname !== `/matches/${failed.key}` && pathname !== "/live" ? failed : null;
  return (
    <>
      <PassingNotice />
      {offered && <UnsavedMatchNotice key={offered.key} matchKey={offered.key} groupId={offered.match.groupId} />}
    </>
  );
}

/** «No se ha podido guardar tu partido»: stays until the person opens the form again or discards the match (MAR-809). */
function UnsavedMatchNotice({ matchKey, groupId }: { matchKey: string; groupId: string }) {
  const styles = useStyles();
  const t = useTranslations("matches.unsaved");
  const insets = useSafeAreaInsets();
  // Gone at the first tap, so a second one can't open another, empty form.
  const [opening, setOpening] = useState(false);
  useEffect(() => AccessibilityInfo.announceForAccessibility(t("failed")), [t]);
  if (opening) return null;
  return (
    // Above the tab bar and the forms' buttons, which stay usable while it waits.
    <View pointerEvents="box-none" style={[styles.frame, { bottom: insets.bottom + 96 }]}>
      <View accessibilityRole="alert" style={[styles.notice, styles.offer]}>
        <Text style={styles.offerText}>{t("failed")}</Text>
        <View style={styles.actions}>
          <Action short inRow outline label={t("discard")} onPress={() => discardFailedSave(matchKey)} />
          <Action
            short
            inRow
            label={t("recover")}
            onPress={() => {
              setOpening(true);
              router.push({ pathname: "/groups/[id]/matches/new", params: { id: groupId, retry: matchKey } });
            }}
          />
        </View>
      </View>
    </View>
  );
}

/** «No se ha podido guardar…», for a few seconds. */
function PassingNotice() {
  const styles = useStyles();
  const t = useTranslations("common");
  const insets = useSafeAreaInsets();
  const upcoming = useTranslations("matches.upcoming");
  const [shown, setShown] = useState<{ notice: FailureNotice } | null>(null);
  useEffect(
    () =>
      onWriteFailure((notice) => {
        setShown({ notice });
        AccessibilityInfo.announceForAccessibility(notice === "alreadyRecorded" ? upcoming(notice) : t(notice));
      }),
    [t, upcoming],
  );
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(timer);
  }, [shown]);
  if (!shown) return null;
  return (
    <View pointerEvents="box-none" style={[styles.frame, { bottom: insets.bottom + 16 }]}>
      <View accessibilityRole="alert" style={styles.notice}>
        <Text style={styles.text}>{shown.notice === "alreadyRecorded" ? upcoming(shown.notice) : t(shown.notice)}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("close")}
          onPress={() => setShown(null)}
          hitSlop={8}
          style={styles.close}
        >
          <Text style={styles.mark}>✕</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  frame: { position: "absolute", left: 12, right: 12, alignItems: "center" },
  notice: {
    width: "100%", maxWidth: 480, flexDirection: "row", alignItems: "center", gap: 8,
    paddingLeft: 16, paddingVertical: 4, paddingRight: 4,
    borderWidth: 3, borderColor: colors.line, borderRadius: 14, backgroundColor: "#ffd0e6", boxShadow: colors.shadow,
  },
  text: { flex: 1, color: colors.ink, fontFamily: theme.font.bold, fontSize: 14, lineHeight: 19 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  mark: { color: colors.ink, fontSize: 14 },
  offer: { flexDirection: "column", alignItems: "stretch", gap: 12, paddingVertical: 14, paddingLeft: 14, paddingRight: 14 },
  offerText: { color: colors.ink, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 21 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
}));
