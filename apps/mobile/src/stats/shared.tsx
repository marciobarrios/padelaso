import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { Avatar, type AvatarSize } from "../components/avatar";
import { useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles } from "../theme";

/** Quiet text on a yellow row, in light and dark mode. */
export const ON_SUN_MUTED = "rgba(20, 22, 58, 0.7)";

export function openPlayer(groupId: string, playerId: string) {
  router.push({ pathname: "/groups/[id]/players/[playerId]", params: { id: groupId, playerId } });
}

/** A section's title inside a Stats tab: 24 points, as on the web. */
export function StatsHeading({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

/**
 * One row of a Stats ranking, as the web's RankingRow: rank, avatar, name, a
 * detail line and a figure on the right. The viewer's row and the chosen
 * player's are yellow. `note` sits under the row, outside its button, so a
 * control in it (the tie-break ⓘ) has its own stop for screen readers.
 */
export function RankingRow({
  player,
  name,
  rank,
  medal,
  badges,
  detail,
  figure,
  note,
  highlighted = false,
  label,
  hint,
  onPress,
}: {
  /** Undefined for a player who has been deleted. */
  player: PlayerSummary | undefined;
  name: string;
  /** Left out when the list is a record, not a ranking («Resultados»). */
  rank?: number | "—";
  medal?: string | null;
  badges?: ReactNode;
  detail?: ReactNode;
  figure: ReactNode;
  note?: ReactNode;
  highlighted?: boolean;
  /** What screen readers say for the whole row. */
  label: string;
  hint?: string;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  return (
    <View style={[styles.card, highlighted && styles.highlighted]}>
      <Pressable
        accessible
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityLabel={label}
        accessibilityHint={onPress ? hint : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && ui.pressed]}
      >
        {rank !== undefined && (
          <View style={styles.rank}>
            <View
              style={[styles.circle, rank === 1 && styles.first, rank === 2 && styles.second, rank === 3 && styles.third]}
            >
              <Text
                style={[styles.rankText, (highlighted || (rank !== "—" && rank <= 3)) && styles.onSun]}
                maxFontSizeMultiplier={1.2}
              >
                {rank}
              </Text>
            </View>
            {medal && <Text style={styles.medal}>{medal}</Text>}
          </View>
        )}
        <Avatar emoji={player?.emoji ?? null} size="sm" />
        <View style={styles.middle}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, highlighted && styles.onSun]} numberOfLines={2}>
              {name}
            </Text>
            {badges}
          </View>
          {detail}
        </View>
        <View style={styles.figure}>{figure}</View>
      </Pressable>
      {note && <View style={[styles.note, rank !== undefined && styles.noteRanked]}>{note}</View>}
    </View>
  );
}

/** A player's avatar and name, opening their card, inside a box that holds more than one player. */
export function PlayerLink({
  groupId,
  player,
  size = "sm",
  onSun = false,
  children,
}: {
  groupId: string;
  player: PlayerSummary;
  size?: AvatarSize;
  onSun?: boolean;
  /** After the name, e.g. an event's count. */
  children?: ReactNode;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const hint = useTranslations("native.players");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint("rowHint")}
      onPress={() => openPlayer(groupId, player.id)}
      style={({ pressed }) => [styles.link, pressed && ui.pressed]}
    >
      <Avatar emoji={player.emoji} size={size} />
      <Text style={[styles.linkName, size === "xs" && styles.linkNameSmall, onSun && styles.onSun]} numberOfLines={1}>
        {player.name}
      </Text>
      {children}
    </Pressable>
  );
}

/** Text styles the Stats boxes share. `onSun` and `onSunMuted` are for yellow rows, in light and dark mode. */
export const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    heading: { paddingHorizontal: 4, color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30 },
    section: { gap: theme.space.sm },
    intro: { paddingHorizontal: 4, color: colors.muted, fontFamily: theme.font.body, fontSize: 13, lineHeight: 20 },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderWidth: 2,
      borderRadius: theme.radius,
    },
    highlighted: { backgroundColor: colors.sun, borderColor: colors.ink, borderWidth: 3, boxShadow: colors.shadow },
    row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, padding: 12 },
    rank: { width: 28, alignItems: "center", gap: 2 },
    circle: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
    first: { backgroundColor: colors.sun, borderColor: colors.ink, borderWidth: 2 },
    second: { backgroundColor: "#e2e4f2", borderColor: colors.ink, borderWidth: 2 },
    third: { backgroundColor: "#ffb783", borderColor: colors.ink, borderWidth: 2 },
    rankText: {
      color: colors.muted,
      fontFamily: theme.font.heading,
      fontSize: 17,
      lineHeight: 22,
      fontVariant: ["tabular-nums"],
    },
    medal: { fontSize: 12, lineHeight: 15 },
    middle: { flex: 1, minWidth: 0, gap: 2 },
    nameRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6 },
    name: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 15, lineHeight: 20 },
    figure: { alignItems: "flex-end", flexShrink: 0 },
    note: { paddingHorizontal: 12, paddingBottom: 4, marginTop: -10 },
    // Under the name: past the rank, the avatar and their gaps.
    noteRanked: { paddingLeft: 12 + 28 + 10 + 32 + 10 },
    link: { flexShrink: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    linkName: { flexShrink: 1, color: colors.text, fontFamily: theme.font.semibold, fontSize: 14 },
    linkNameSmall: { fontSize: 12 },
    strong: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, fontVariant: ["tabular-nums"] },
    small: { color: colors.text, fontFamily: theme.font.body, fontSize: 12, lineHeight: 17, fontVariant: ["tabular-nums"] },
    muted: { color: colors.muted },
    up: { color: colors.accent },
    down: { color: colors.danger },
    onSun: { color: colors.ink },
    onSunMuted: { color: ON_SUN_MUTED },
  }),
);
