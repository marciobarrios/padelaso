import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { isLoaded } from "expo-font";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useAppearance } from "../appearance";
import { theme, themedStyles, useColors } from "../theme";
import { Section } from "./ui";

const icons = {
  system: "M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM12 17v4M8 21h8",
  light: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M20.9 13.35A9 9 0 0 1 10.65 3.1a9 9 0 1 0 10.25 10.25Z",
};

const modes = ["system", "light", "dark"] as const;

/** Slides the selected pill to the chosen option, or jumps there with reduced motion. */
function useSlide(index: number, width: number) {
  const [x] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  useEffect(() => {
    if (!width) return;
    const target = index * width;
    if (!placed.current) {
      placed.current = true;
      x.setValue(target);
      return;
    }
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) return x.setValue(target);
      Animated.spring(x, { toValue: target, damping: 22, stiffness: 260, mass: 0.9, useNativeDriver: true }).start();
    });
    return () => {
      cancelled = true;
    };
  }, [index, width, x]);
  return x;
}

export function AppearancePicker() {
  const t = useTranslations("settings.appearance");
  const { mode, choose } = useAppearance();
  const colors = useColors();
  const { width, fontScale } = useWindowDimensions();
  const inline = width / fontScale >= 420;
  const styles = useStyles();
  const font = isLoaded(theme.font.bold) ? theme.font.bold : undefined;
  const [slot, setSlot] = useState(0);
  const x = useSlide(modes.indexOf(mode), slot);
  return (
    // The toggle is its own box, with the title above it, as on the web's Settings.
    <Section title={t("title")} bare>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("title")} style={styles.group}>
        {slot > 0 && <Animated.View pointerEvents="none" style={[styles.pill, { width: slot, transform: [{ translateX: x }] }]} />}
        {modes.map((value, index) => {
          const checked = mode === value;
          const color = checked ? colors.background : colors.muted;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              accessibilityLabel={t(value)}
              onPress={() => choose(value)}
              onLayout={index === 0 ? (event) => setSlot(event.nativeEvent.layout.width) : undefined}
              style={({ pressed }) => [styles.option, inline && styles.inline, pressed && styles.pressed]}
            >
              <Svg width={20} height={20} viewBox="0 0 24 24">
                <Path d={icons[value]} stroke={color} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              {/* Up to here «Sistema» fits its third of the row. */}
              <Text maxFontSizeMultiplier={2} style={{ fontFamily: font, fontSize: 14, color, textAlign: "center" }}>{t(value)}</Text>
            </Pressable>
          );
        })}
      </View>
    </Section>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  group: {
    flexDirection: "row", padding: theme.space.xs, backgroundColor: colors.surface,
    borderWidth: 3, borderRadius: theme.radius, borderColor: colors.line, boxShadow: colors.shadow,
  },
  option: {
    flex: 1, alignItems: "center", justifyContent: "center", gap: theme.space.xs,
    minHeight: 48, paddingVertical: theme.space.sm,
  },
  pill: {
    position: "absolute", top: theme.space.xs, bottom: theme.space.xs, left: theme.space.xs,
    backgroundColor: colors.text, borderRadius: theme.radius - 3 - theme.space.xs,
  },
  inline: { flexDirection: "row", gap: theme.space.sm },
  pressed: { opacity: 0.75 },
}));
