import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { createGroup, newGroupCreation, type GroupCreation } from "@padelaso/data/queries";
import { DEFAULT_GROUP_EMOJI, GROUP_EMOJIS, GROUP_NAME_MAX_LENGTH } from "@padelaso/domain/groups";
import { deviceTimeZone } from "@padelaso/domain/season-lifecycle";
import { Action, Body, ErrorText, Field, Screen } from "../../components/ui";
import { supabase } from "../../auth/client";
import { useMounted } from "../../groups/use-mounted";
import { theme } from "../../theme";

export { RouteError as ErrorBoundary } from "../../components/route-error";

export default function CreateGroupScreen() {
  const t = useTranslations("groups");
  const native = useTranslations("native");
  const mounted = useMounted();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState<string>(DEFAULT_GROUP_EMOJI);
  const [busy, setBusy] = useState(false);
  // Kept across failed tries, so a retry after a lost reply opens the group it made.
  const creation = useRef<GroupCreation | null>(null);
  const [error, setError] = useState<"nameRequired" | "createFailed" | null>(null);

  async function create() {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("nameRequired");
      return;
    }
    if (!supabase) return;
    setBusy(true);
    setError(null);
    try {
      // Seasons follow the creator's calendar, like on the web.
      creation.current ??= newGroupCreation();
      const group = await createGroup(supabase, { name: trimmed, emoji, timezone: deviceTimeZone() }, creation.current);
      // Next, as on the web: invite friends, or skip to the group.
      if (mounted.current) router.replace(`/groups/${group.id}/invite`);
    } catch {
      if (!mounted.current) return;
      setError("createFailed");
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Field
        label={t("namePlaceholder")}
        value={name}
        onChangeText={(value) => {
          setName(value);
          if (error === "nameRequired") setError(null);
        }}
        onSubmitEditing={() => void create()}
        maxLength={GROUP_NAME_MAX_LENGTH}
        autoFocus
        editable={!busy}
        returnKeyType="done"
      />
      <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={t("icon")}>
        <Body muted>{t("icon")}</Body>
        <View style={styles.emojis}>
          {GROUP_EMOJIS.map((option) => {
            const selected = option === emoji;
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityLabel={option}
                accessibilityState={{ checked: selected, disabled: busy }}
                disabled={busy}
                onPress={() => setEmoji(option)}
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
      {error && <ErrorText>{native(`groupForm.${error}`)}</ErrorText>}
      <Action
        label={busy ? t("creating") : t("createGroup")}
        disabled={busy}
        onPress={() => void create()}
      />
    </Screen>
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
