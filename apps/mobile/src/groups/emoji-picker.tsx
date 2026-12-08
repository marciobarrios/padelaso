import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { GROUP_EMOJIS } from "@padelaso/domain/groups";
import { Body } from "../components/ui";
import { theme } from "../theme";

/** The group icon choice, when creating a group and in its settings. */
export function GroupEmojiPicker({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (emoji: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("groups");
  return (
    <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={t("icon")}>
      <Body muted>{t("icon")}</Body>
      <View style={styles.emojis}>
        {GROUP_EMOJIS.map((option) => {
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
  },
  selected: { borderColor: theme.color.accent },
  emojiText: { fontSize: 24 },
});
