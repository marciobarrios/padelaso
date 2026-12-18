import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { Avatar } from "../components/avatar";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";
import { SentenceToken } from "./sentence";

/** The sentence's «todos»: whose statistics to show. */
export function PlayerFilter({
  players,
  selected,
  onSelect,
  children,
}: {
  players: readonly PlayerSummary[];
  selected: PlayerSummary | undefined;
  onSelect: (playerId: string | null) => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const t = useTranslations("stats.playerFilter");
  const native = useTranslations("native.stats");
  const option = (id: string | null, name: string, avatar: ReactNode) => {
    const current = (selected?.id ?? null) === id;
    return (
      <Pressable
        key={id ?? "all"}
        accessibilityRole="button"
        accessibilityState={{ selected: current }}
        onPress={() => {
          setOpen(false);
          onSelect(id);
        }}
        style={({ pressed }) => [styles.option, current && styles.current, pressed && ui.pressed]}
      >
        {avatar}
        <Text style={[styles.name, current && styles.currentText]} numberOfLines={2}>
          {name}
        </Text>
      </Pressable>
    );
  };
  return (
    <>
      <SentenceToken
        tilt="left"
        label={native("filter", { name: selected?.name ?? t("all") })}
        hint={native("filterHint")}
        onPress={() => setOpen(true)}
      >
        {children}
      </SentenceToken>
      <Sheet title={t("title")} visible={open} onClose={() => setOpen(false)}>
        {option(
          null,
          t("all"),
          <View style={styles.everyone}>
            <Icon name="users" color={colors.muted} size={16} />
          </View>,
        )}
        {players.map((player) => option(player.id, player.name, <Avatar emoji={player.emoji} size="sm" />))}
      </Sheet>
    </>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    option: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minHeight: 48,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
    },
    current: { backgroundColor: colors.tint },
    name: { flex: 1, color: colors.text, fontFamily: theme.font.semibold, fontSize: 15 },
    currentText: { color: colors.accent },
    everyone: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.border,
    },
  }),
);
