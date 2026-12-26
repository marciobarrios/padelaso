import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { theme, themedStyles } from "../theme";
import { onWriteFailure, type FailureNotice } from "./background";

/** «No se ha podido guardar…» over every screen when a background write fails (./background). */
export function WriteFailureNotice() {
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
}));
