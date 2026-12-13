import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { GROUP_EMOJIS } from "@padelaso/domain/groups";
import { chooseEmoji, chooseMascot, PLAYER_MASCOTS, type PlayerAvatarChoice } from "@padelaso/domain/mascots";
import { PLAYER_EMOJIS } from "@padelaso/domain/players";
import { Body } from "../components/ui";
import { MASCOT_IMAGES } from "../players/mascot-images";
import { theme } from "../theme";

type PickerProps = {
  value: string;
  onChange: (emoji: string) => void;
  disabled: boolean;
};

/** The group icon choice, when creating a group and in its settings. */
export function GroupEmojiPicker(props: PickerProps) {
  const t = useTranslations("groups");
  return <EmojiPicker label={t("icon")} options={GROUP_EMOJIS} {...props} />;
}

/** A player's avatar choice, when adding or editing one: a drawn character or an emoji. */
export function PlayerAvatarPicker({
  value,
  onChange,
  disabled,
}: {
  value: PlayerAvatarChoice;
  onChange: (avatar: PlayerAvatarChoice) => void;
  disabled: boolean;
}) {
  const t = useTranslations("players");
  return (
    <View style={styles.field}>
      <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={t("avatarCharacters")}>
        <Body muted>{t("avatarCharacters")}</Body>
        <View style={styles.emojis}>
          {PLAYER_MASCOTS.map((mascot) => {
            const selected = value.mascot === mascot.id;
            return (
              <Pressable
                key={mascot.id}
                accessibilityRole="radio"
                accessibilityLabel={t(`mascots.${mascot.id}`)}
                accessibilityState={{ checked: selected, disabled }}
                disabled={disabled}
                onPress={() => onChange(chooseMascot(mascot))}
                style={[styles.emoji, selected && styles.selected]}
              >
                <Image source={MASCOT_IMAGES[mascot.id]} style={styles.mascot} accessibilityIgnoresInvertColors />
              </Pressable>
            );
          })}
        </View>
      </View>
      <EmojiPicker
        label={t("avatarEmojis")}
        options={PLAYER_EMOJIS}
        value={value.mascot ? "" : value.emoji}
        onChange={(emoji) => onChange(chooseEmoji(emoji))}
        disabled={disabled}
      />
    </View>
  );
}

function EmojiPicker({
  label,
  options,
  value,
  onChange,
  disabled,
}: PickerProps & { label: string; options: readonly string[] }) {
  return (
    <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Body muted>{label}</Body>
      <View style={styles.emojis}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityLabel={option}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(option)}
              style={[styles.emoji, selected && styles.selected]}
            >
              <Text style={styles.emojiText} maxFontSizeMultiplier={1.5}>
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: theme.space.sm },
  emojis: { flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm },
  emoji: {
    width: 48,
    height: 48,
    borderRadius: theme.radius,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: theme.color.surface,
    overflow: "hidden",
  },
  selected: { borderColor: theme.color.accent },
  emojiText: { fontSize: 24 },
  mascot: { width: 44, height: 44 },
});
