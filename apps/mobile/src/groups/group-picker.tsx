import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import type { GroupSummary } from "@padelaso/data/queries";
import { supabase } from "../auth/client";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { Action, ErrorText, LoadingStatus } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";

/**
 * The group switch's sheet, as on the web: the person's groups with the active
 * one checked, then creating or joining one and the active group's settings.
 * It reads the groups each time it opens, so one they left is gone.
 */
export function GroupPicker({
  visible,
  activeId,
  onClose,
  onPick,
}: {
  visible: boolean;
  activeId: string;
  onClose: () => void;
  /** Only called with another group; the sheet is already closing. */
  onPick: (groupId: string) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("groups");
  const native = useTranslations("native.account");
  const common = useTranslations("common");
  const [groups, setGroups] = useState<GroupSummary[] | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible || !supabase) return;
    const abort = new AbortController();
    void supabase
      .from("groups")
      .select("id,name,emoji")
      .order("created_at")
      .abortSignal(abort.signal)
      .then(({ data, error }) => {
        if (!abort.signal.aborted) setGroups(error ? "failed" : data);
      });
    return () => {
      abort.abort();
      setGroups(null);
    };
  }, [visible, attempt]);

  const open = (navigate: () => void) => {
    onClose();
    navigate();
  };

  return (
    <Sheet visible={visible} title={t("yourGroups")} onClose={onClose}>
      <View style={styles.list}>
        {groups === null ? (
          <LoadingStatus label={native("loadingGroups")} />
        ) : groups === "failed" ? (
          <>
            <ErrorText>{native("groupsFailed")}</ErrorText>
            <Action
              outline
              label={common("retry")}
              onPress={() => {
                setGroups(null);
                setAttempt((value) => value + 1);
              }}
            />
          </>
        ) : (
          groups.map((group) => {
            const active = group.id === activeId;
            return (
              <Pressable
                key={group.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={group.name}
                onPress={() => {
                  onClose();
                  if (!active) onPick(group.id);
                }}
                style={({ pressed }) => [styles.group, active && styles.active, pressed && styles.pressed]}
              >
                <Text style={styles.emoji}>{group.emoji}</Text>
                <Text style={styles.name} numberOfLines={1}>{group.name}</Text>
                {active && <Icon name="check" size={18} strokeWidth={2.5} color={colors.accent} />}
              </Pressable>
            );
          })
        )}
        <View style={styles.row}>
          <View style={styles.half}>
            <Action outline short icon="plus" label={t("createGroup")} onPress={() => open(() => router.push("/groups/new"))} />
          </View>
          <View style={styles.half}>
            <Action outline short icon="userPlus" label={t("join")} onPress={() => open(() => router.push("/groups/join"))} />
          </View>
        </View>
        <Action outline short icon="settings" label={t("settings")} onPress={() => open(() => router.push(`/groups/${activeId}/settings`))} />
      </View>
    </Sheet>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    // Room on the right and below for the buttons' print shadow.
    list: { gap: 12, paddingRight: 4, paddingBottom: 4 },
    group: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 12,
      paddingVertical: theme.space.sm,
      borderRadius: 13,
      borderWidth: 2,
      borderColor: colors.border,
    },
    active: { borderColor: colors.accent, backgroundColor: colors.tint },
    pressed: { opacity: 0.75 },
    emoji: { fontSize: 20 },
    name: { flex: 1, minWidth: 0, color: colors.text, fontFamily: theme.font.semibold, fontSize: 16 },
    row: { flexDirection: "row", gap: 12, paddingTop: theme.space.xs },
    half: { flex: 1 },
  }),
);
