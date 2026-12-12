import { Image, StyleSheet, Text } from "react-native";
import { playerMascot } from "@padelaso/domain/mascots";
import { MASCOT_IMAGES } from "./mascot-images";

const DELETED_PLAYER_EMOJI = "👤";

/**
 * A player's avatar where the screens used to print their emoji: the drawn
 * character when they wear one this build knows, else the emoji. `size` is the
 * emoji's font size; the character takes the box that emoji would.
 */
export function PlayerAvatar({
  player,
  size,
}: {
  player: { emoji: string; mascot?: string | null } | undefined;
  size: number;
}) {
  const mascot = playerMascot(player?.mascot);
  if (mascot) {
    const box = Math.round(size * 1.4);
    return (
      <Image
        source={MASCOT_IMAGES[mascot.id]}
        style={[styles.image, { width: box, height: box, borderRadius: box / 2 }]}
        accessibilityIgnoresInvertColors
        accessible={false}
      />
    );
  }
  return (
    <Text style={{ fontSize: size }} maxFontSizeMultiplier={1.5}>
      {player?.emoji ?? DELETED_PLAYER_EMOJI}
    </Text>
  );
}

const styles = StyleSheet.create({
  image: { resizeMode: "cover" },
});
