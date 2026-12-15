import { Pressable, StyleSheet, Text, View } from "react-native";
import { isLoaded } from "expo-font";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useAppearance } from "../appearance";
import { theme, themedStyles, useColors } from "../theme";
import { Card } from "./ui";

const icons = {
  system: "M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM12 17v4M8 21h8",
  light: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M20.9 13.35A9 9 0 0 1 10.65 3.1a9 9 0 1 0 10.25 10.25Z",
};

export function AppearancePicker() {
  const t = useTranslations("settings.appearance");
  const { mode, choose } = useAppearance();
  const colors = useColors();
  const styles = useStyles();
  const font = isLoaded(theme.font.bold) ? theme.font.bold : undefined;
  return (
    <Card>
      <Text accessibilityRole="header" style={{ fontFamily: font, fontSize: 20, color: colors.text }}>
        {t("title")}
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("title")} style={styles.group}>
        {(["system", "light", "dark"] as const).map((value) => {
          const checked = mode === value;
          const color = checked ? colors.ink : colors.text;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              accessibilityLabel={t(value)}
              onPress={() => choose(value)}
              style={({ pressed }) => [styles.option, checked && styles.checked, pressed && styles.pressed]}
            >
              <Svg width={24} height={24} viewBox="0 0 24 24">
                <Path d={icons[value]} stroke={color} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <Text style={{ fontFamily: font, fontSize: 14, color, textAlign: "center" }}>{t(value)}</Text>
              {checked && (
                <Svg width={16} height={16} viewBox="0 0 24 24" style={styles.check}>
                  <Path d="m5 12 4 4L19 6" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              )}
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  group: { flexDirection: "row", gap: theme.space.sm },
  option: {
    flex: 1, alignItems: "center", justifyContent: "center", gap: theme.space.sm,
    paddingVertical: 12, borderWidth: 2, borderRadius: 12, borderColor: colors.border,
  },
  checked: { backgroundColor: colors.sun, borderColor: colors.ink },
  check: { position: "absolute", right: 4, top: 4 },
  pressed: { opacity: 0.75 },
}));
