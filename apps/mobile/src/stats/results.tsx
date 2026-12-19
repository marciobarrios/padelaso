import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { getRecentForm } from "@padelaso/domain/stats";
import type { Match } from "@padelaso/domain/types";
import { Avatar } from "../components/avatar";
import { Icon } from "../components/icon";
import { Body, useStyles as useUIStyles } from "../components/ui";
import { MatchRow } from "../matches/matches";
import { theme, themedStyles, useColors } from "../theme";
import { openPlayer, RankingRow, StatsHeading, useStyles as useSharedStyles } from "./shared";
import type { StatsView } from "./stats-view";

type Players = ReadonlyMap<string, PlayerSummary>;

/**
 * Ranking › «Resultados», as on the web: each player's record in the period,
 * or the chosen player's numbers and matches, then the MVP.
 */
export function Results({
  groupId,
  view,
  players,
  player,
  period,
}: {
  groupId: string;
  view: StatsView;
  players: Players;
  /** The chosen player; undefined for everyone. */
  player: PlayerSummary | undefined;
  period: string;
}) {
  const shared = useSharedStyles();
  const t = useTranslations("stats.general");
  return (
    <>
      {player && view.playerStats && <PersonalStats groupId={groupId} player={player} stats={view.playerStats} />}
      {player ? (
        <View style={shared.section}>
          <StatsHeading>{t("matches")}</StatsHeading>
          {view.playerMatches.length === 0 && <Body muted>{t("noResults")}</Body>}
          {view.playerMatches.map((match) => (
            <MatchRow key={match.id} groupId={groupId} match={match} players={players} />
          ))}
        </View>
      ) : (
        <View style={shared.section}>
          <StatsHeading>{t("results")}</StatsHeading>
          <Text style={shared.intro}>{t("resultsIntro", { period })}</Text>
          {view.results.length === 0 && <Body muted>{t("noResults")}</Body>}
          {view.results.map((stats) => {
            const row = players.get(stats.playerId);
            return row ? (
              <ResultRow key={row.id} groupId={groupId} player={row} stats={stats} matches={view.matches} />
            ) : null;
          })}
        </View>
      )}
      <Mvp groupId={groupId} mvp={view.mvp} players={players} />
    </>
  );
}

function PersonalStats({
  groupId,
  player,
  stats,
}: {
  groupId: string;
  player: PlayerSummary;
  stats: NonNullable<StatsView["playerStats"]>;
}) {
  const ui = useUIStyles();
  const shared = useSharedStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const hint = useTranslations("native.players");
  const figures = [
    { value: stats.matches, label: t("matches"), tone: null },
    { value: stats.wins, label: t("wins"), tone: shared.up },
    { value: stats.losses, label: t("losses"), tone: shared.down },
  ];
  return (
    <View style={ui.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${player.name}. ${t("personalStats")}`}
        accessibilityHint={hint("rowHint")}
        onPress={() => openPlayer(groupId, player.id)}
        style={({ pressed }) => [styles.person, pressed && ui.pressed]}
      >
        <Avatar emoji={player.emoji} />
        <View style={shared.middle}>
          <Text style={shared.name} numberOfLines={2}>
            {player.name}
          </Text>
          <Text style={[shared.small, shared.muted]}>{t("personalStats")}</Text>
        </View>
      </Pressable>
      <View style={styles.figures}>
        {figures.map(({ value, label, tone }) => (
          <View key={label} accessible accessibilityLabel={`${value} ${label}`} style={styles.figure}>
            <Text style={[styles.figureValue, tone]}>{value}</Text>
            <Text style={[shared.small, shared.muted]}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A record, not a ranking, so it has no position (as on the web). */
function ResultRow({
  groupId,
  player,
  stats,
  matches,
}: {
  groupId: string;
  player: PlayerSummary;
  stats: StatsView["results"][number];
  matches: Match[];
}) {
  const shared = useSharedStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const hint = useTranslations("native.players");
  const format = useFormatter();
  const record = t("record", { wins: stats.wins, losses: stats.losses, matches: stats.matches });
  const { currentStreak } = stats;
  const streak =
    currentStreak !== 0 && t("streak", { count: Math.abs(currentStreak), result: currentStreak > 0 ? "win" : "loss" });
  const form = getRecentForm(player.id, matches);
  const recentForm =
    form.length > 0 &&
    t("recentForm", {
      results: form.map((result) => t("recentResult", { result: result === "W" ? "win" : "loss" })).join(", "),
    });
  return (
    <RankingRow
      player={player}
      name={player.name}
      label={[player.name, record, recentForm, t("winRate", { percent: Math.round(stats.winRate * 100) }), streak]
        .filter(Boolean)
        .join(". ")}
      hint={hint("rowHint")}
      onPress={() => openPlayer(groupId, player.id)}
      detail={
        <View style={styles.detail}>
          <Text style={[shared.small, shared.muted]}>{record}</Text>
          <View style={styles.dots}>
            {form.map((result, index) => (
              <View key={index} style={[styles.dot, result === "W" ? styles.win : styles.loss]} />
            ))}
          </View>
        </View>
      }
      figure={
        <>
          <Text style={shared.strong}>{format.number(stats.winRate, { style: "percent" })}</Text>
          {currentStreak !== 0 && (
            <Text style={[shared.small, currentStreak > 0 ? shared.up : shared.down]}>
              {currentStreak > 0 ? "🔥" : "💀"} {Math.abs(currentStreak)}
            </Text>
          )}
        </>
      }
    />
  );
}

/** «MVP», folded until tapped: the three players with most votes in the period. */
function Mvp({ groupId, mvp, players }: { groupId: string; mvp: StatsView["mvp"]; players: Players }) {
  const ui = useUIStyles();
  const shared = useSharedStyles();
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("stats.general");
  const hint = useTranslations("native.players");
  const [open, setOpen] = useState(false);
  if (mvp.length === 0) return null;
  return (
    <View style={[ui.card, styles.box]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="MVP"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.boxHeader, pressed && ui.pressed]}
      >
        <View style={styles.boxIcon}>
          <Text style={styles.boxEmoji}>🏆</Text>
        </View>
        <Text style={styles.boxTitle}>MVP</Text>
        <View style={open && styles.flipped}>
          <Icon name="chevronDown" color={colors.text} size={20} />
        </View>
      </Pressable>
      {open && (
        <View style={styles.boxBody}>
          {mvp.slice(0, 3).map((entry, index) => {
            const voted = players.get(entry.playerId);
            if (!voted) return null;
            const votes = t("votes", { count: entry.count });
            return (
              <Pressable
                key={voted.id}
                accessibilityRole="button"
                accessibilityLabel={`${index + 1}. ${voted.name}. ${votes}`}
                accessibilityHint={hint("rowHint")}
                onPress={() => openPlayer(groupId, voted.id)}
                style={({ pressed }) => [shared.card, shared.row, pressed && ui.pressed]}
              >
                <Text style={styles.place}>{index + 1}</Text>
                <Avatar emoji={voted.emoji} size="sm" />
                <Text style={[shared.name, styles.grow]} numberOfLines={2}>
                  {voted.name}
                </Text>
                <Text style={styles.badge}>{votes}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    grow: { flex: 1 },
    person: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
    figures: { flexDirection: "row", gap: 12 },
    figure: { flex: 1, alignItems: "center" },
    figureValue: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30, fontVariant: ["tabular-nums"] },
    detail: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8 },
    dots: { flexDirection: "row", gap: 2 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    win: { backgroundColor: colors.accent },
    loss: { backgroundColor: colors.danger },
    box: { padding: 0, gap: 0 },
    boxHeader: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, padding: 12 },
    boxIcon: {
      width: 40,
      height: 40,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.sun,
    },
    boxEmoji: { fontSize: 20 },
    boxTitle: { flex: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    flipped: { transform: [{ rotate: "180deg" }] },
    boxBody: { gap: 8, padding: 12, borderTopWidth: 2, borderTopColor: colors.border, borderStyle: "dashed" },
    place: { width: 24, textAlign: "center", color: colors.muted, fontFamily: theme.font.heading, fontSize: 18 },
    badge: {
      overflow: "hidden",
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      backgroundColor: colors.tint,
      color: colors.text,
      fontFamily: theme.font.semibold,
      fontSize: 12,
    },
  }),
);
