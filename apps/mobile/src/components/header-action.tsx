import { Pressable, StyleSheet } from "react-native";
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
