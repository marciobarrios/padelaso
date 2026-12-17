import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { theme, themedStyles } from "../theme";
import { onWriteFailure } from "./background";

/** «No se ha podido guardar…» over every screen when a background write fails (./background). */
export function WriteFailureNotice() {
  const styles = useStyles();
  const t = useTranslations("common");
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState(0);
  useEffect(
    () =>
      onWriteFailure(() => {
        setShown(Date.now());
        AccessibilityInfo.announceForAccessibility(t("saveFailed"));
      }),
    [t],
  );
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(0), 6000);
    return () => clearTimeout(timer);
  }, [shown]);
  if (!shown) return null;
  return (
    <View pointerEvents="box-none" style={[styles.frame, { bottom: insets.bottom + 16 }]}>
      <View accessibilityRole="alert" style={styles.notice}>
        <Text style={styles.text}>{t("saveFailed")}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("close")}
          onPress={() => setShown(0)}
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
