import { StyleSheet, Text, View } from "react-native";
import { themedStyles } from "../theme";

/** The web's PlayerAvatar backgrounds, picked by the emoji so a player keeps one colour everywhere. */
const avatarColors = ["#c9f5e2", "#ffd0e6", "#ffe14d", "#c9b6ff", "#b9c8ff", "#ffbc83"];

/** The web's PlayerAvatar sizes: xs 24, sm 32, md 40, lg 56. */
const sizes = { xs: [24, 12], sm: [32, 16], md: [40, 20], lg: [56, 30] } as const;

export type AvatarSize = keyof typeof sizes;

export function avatarColor(emoji: string) {
  return avatarColors[(emoji.codePointAt(0) ?? 0) % avatarColors.length];
}

/**
 * A player's emoji in its coloured circle with a ring in the card colour, as
 * the web shows players. Screen readers skip it: the player's name is beside it.
 * `null` is a deleted player, shown as 👤 on grey.
 */
export function Avatar({ emoji, size = "md" }: { emoji: string | null; size?: AvatarSize }) {
  const styles = useStyles();
  const [box, font] = sizes[size];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        { width: box, height: box, borderRadius: box / 2 },
        emoji ? { backgroundColor: avatarColor(emoji) } : styles.deleted,
      ]}
    >
      <Text style={{ fontSize: font, lineHeight: box - 4 }} allowFontScaling={false}>
        {emoji ?? "👤"}
      </Text>
    </View>
  );
}

/** A team's avatars overlapping, as on the web's match cards. */
export function AvatarStack({ emojis, size = "sm" }: { emojis: (string | null)[]; size?: AvatarSize }) {
  const styles = useStyles();
  return (
    <View style={styles.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {emojis.map((emoji, index) => (
        <View key={index} style={index > 0 && styles.overlap}>
          <Avatar emoji={emoji} size={size} />
        </View>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    circle: { alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.surface, flexShrink: 0 },
    deleted: { backgroundColor: colors.border },
    stack: { flexDirection: "row" },
    overlap: { marginLeft: -8 },
  }),
);
