import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { GROUP_EMOJIS } from "@padelaso/domain/groups";
import { PLAYER_EMOJIS } from "@padelaso/domain/players";
import { Body } from "../components/ui";
import { theme, themedStyles } from "../theme";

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

/** A player's avatar choice, when adding or editing one. */
export function PlayerEmojiPicker(props: PickerProps) {
  const t = useTranslations("players");
  return <EmojiPicker label={t("pickAvatar")} options={PLAYER_EMOJIS} {...props} />;
}

function EmojiPicker({
  label,
  options,
  value,
  onChange,
  disabled,
}: PickerProps & { label: string; options: readonly string[] }) {
  const styles = useStyles();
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

const useStyles = themedStyles((colors) => StyleSheet.create({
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
    backgroundColor: colors.surface,
  },
  selected: { borderColor: colors.accent },
  emojiText: { fontSize: 24 },
}));
