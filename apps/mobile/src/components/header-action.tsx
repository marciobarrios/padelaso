import { Pressable, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";
import { themedStyles, useColors } from "../theme";

/**
 * The round white «+» at a header's right edge, as on the web's headers: a 3 px
 * outline and the print shadow. `label` is what screen readers say.
 */
export function HeaderAction({ label, onPress }: { label: string; onPress: () => void }) {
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
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path d="M12 4v16M4 12h16" stroke={colors.ink} strokeWidth={2.5} strokeLinecap="round" />
      </Svg>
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
