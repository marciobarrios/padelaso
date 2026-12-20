import type { ReactElement } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { themedStyles, useColors } from "../theme";
import { Icon, type IconName } from "./icon";

/**
 * A round white button at a header's right edge, as on the web's headers: a 3 px
 * outline and the print shadow. `label` is what screen readers say.
 */
export function HeaderAction({
  label,
  onPress,
  icon = "plus",
  color,
}: {
  label: string;
  onPress: () => void;
  /** The «+» by default, as on Partidos. */
  icon?: IconName;
  /** The icon's colour; ink by default. */
  color?: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Icon name={icon} color={color ?? colors.ink} size={icon === "plus" ? 22 : 18} strokeWidth={2.5} />
    </Pressable>
  );
}

const android = Platform.OS === "android";

/** The light theme's red in both: dark mode's lighter red is too faint on the white button. */
export const headerDanger = "#be174e";

/** A screen's header options for its buttons; null clears them, as the header keeps the last ones it was given. */
export function headerActions(buttons: ReactElement | null) {
  if (!buttons) return { headerRight: () => null, unstable_headerRightItems: () => [] };
  // Android's header cuts each of its children at its edges, shadow included. Left collapsable,
  // this row would be flattened away and each button cut on its own.
  const element = (
    <View collapsable={!android} style={row.actions}>
      {buttons}
    </View>
  );
  return {
    headerRight: () => element,
    // iOS 26 would draw its glass capsule behind them.
    unstable_headerRightItems: () => [{ type: "custom" as const, element, hidesSharedBackground: true }],
  };
}

const row = StyleSheet.create({
  actions: {
    flexDirection: "row",
    gap: 8,
    // Room for the 4 px print shadow, taken back off the margins so the buttons stay put.
    ...(android && { paddingRight: 4, paddingBottom: 4, marginRight: -4, marginBottom: -4 }),
  },
});

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    action: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 3,
      borderColor: colors.ink,
      backgroundColor: "white",
      boxShadow: colors.shadow,
      alignItems: "center",
      justifyContent: "center",
    },
    pressed: { opacity: 0.65 },
  }),
);
