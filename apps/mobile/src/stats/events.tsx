import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { getEventConfig } from "@padelaso/domain/events";
import { yearIfEarlier } from "@padelaso/domain/seasons";
import type { EventLeaderboardEntry } from "@padelaso/domain/stats";
import type { MatchEventType } from "@padelaso/domain/types";
import { TIME_ZONE } from "@padelaso/i18n";
import { Ball } from "../components/ball";
import { Icon } from "../components/icon";
import { Body, useStyles as useUIStyles } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";
import { openPlayer, PlayerLink, useStyles as useSharedStyles } from "./shared";
import type { StatsView } from "./stats-view";

/** «3 · 1,5/p»: the count and, once a player has played enough, the rate per match. */
function CountRate({ entry }: { entry: EventLeaderboardEntry }) {
  const shared = useSharedStyles();
  const styles = useStyles();
  const t = useTranslations("stats.events");
  const format = useFormatter();
  const rate = entry.eligible
    ? t("perMatch", { value: format.number(entry.perMatch, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
    : "—";
  return (
    <Text style={[shared.small, shared.muted, styles.count]}>
      <Text style={styles.label}>{entry.count}</Text> · {rate}
    </Text>
  );
}

/** «Eventos», as on the web: who leads each event, with the full list folded under it. */
export function Events({
  groupId,
  view,
  players,
  selectedPlayer,
}: {
  groupId: string;
  view: StatsView;
  players: ReadonlyMap<string, PlayerSummary>;
  selectedPlayer: string | null;
}) {
  const ui = useUIStyles();
  const shared = useSharedStyles();
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("stats.events");
  const m = useMessage();
  const format = useFormatter();
  const [expanded, setExpanded] = useState<MatchEventType | null>(null);
  if (view.leaderboards.length === 0)
    return (
      <>
        <Ball />
        <Body muted>{t("empty")}</Body>
      </>
    );
  return (
    <View style={styles.list}>
      {view.leaderboards.map((board) => {
        const config = getEventConfig(board.type);
        const label = m(config.label);
        const top = board.entries[0];
        if (selectedPlayer)
          return (
            <View key={board.type} accessible style={[ui.card, styles.head]}>
              <Text style={styles.emoji}>{config.emoji}</Text>
              <Text style={[styles.label, styles.grow]}>{label}</Text>
              {top && <CountRate entry={top} />}
            </View>
          );
        const topPlayer = top && players.get(top.playerId);
        const open = expanded === board.type;
        const record = view.eventRecords.get(board.type);
        const recordPlayer = record && record.count >= 2 ? players.get(record.playerId) : undefined;
        const total = t("total", { count: board.totalCount });
        return (
          <View key={board.type} style={[ui.card, styles.board]}>
            <View style={styles.head}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={`${t("leaderboard", { event: label })}. ${total}`}
                onPress={() => setExpanded(open ? null : board.type)}
                style={({ pressed }) => [styles.toggle, pressed && ui.pressed]}
              >
                <Text style={styles.emoji}>{config.emoji}</Text>
                <View style={styles.grow}>
                  <Text style={styles.label}>{label}</Text>
                  <Text style={[shared.small, shared.muted]}>{total}</Text>
                </View>
                <View style={open && styles.flipped}>
                  <Icon name="chevronDown" color={colors.muted} size={16} />
                </View>
              </Pressable>
              {topPlayer && (
                <View style={styles.top}>
                  <PlayerLink groupId={groupId} player={topPlayer}>
                    <CountRate entry={top} />
                  </PlayerLink>
                </View>
              )}
            </View>
            {open && record && recordPlayer && (
              <Text
                accessibilityRole="button"
                onPress={() => openPlayer(groupId, recordPlayer.id)}
                style={[shared.small, shared.muted, styles.record]}
              >
                {"🏆  "}
                {t.rich("record", {
                  name: recordPlayer.name,
                  count: record.count,
                  date: format.dateTime(new Date(record.date), {
                    day: "numeric",
                    month: "short",
                    ...yearIfEarlier(record.date, TIME_ZONE),
                  }),
                  player: (chunks) => (
                    <Text key="player" style={styles.recordName}>
                      {chunks}
                    </Text>
                  ),
                })}
              </Text>
            )}
            {open && (
              <View style={styles.entries}>
                {board.entries.map((entry, index) => {
                  const player = players.get(entry.playerId);
                  return player ? (
                    <View key={player.id} style={styles.entry}>
                      <Text style={styles.place}>{index + 1}</Text>
                      <View style={styles.grow}>
                        <PlayerLink groupId={groupId} player={player} size="xs" />
                      </View>
                      <CountRate entry={entry} />
                    </View>
                  ) : null;
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    list: { gap: 12 },
    board: { padding: 0, gap: 0 },
    head: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
    toggle: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
    top: { maxWidth: "50%" },
    emoji: { fontSize: 24 },
    grow: { flex: 1, minWidth: 0 },
    label: { color: colors.text, fontFamily: theme.font.semibold, fontSize: 14, lineHeight: 19 },
    count: { flexShrink: 0 },
    flipped: { transform: [{ rotate: "180deg" }] },
    record: { paddingHorizontal: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
    recordName: { color: colors.text, fontFamily: theme.font.bold, textDecorationLine: "underline" },
    entries: { paddingHorizontal: 12, paddingVertical: 4, borderTopWidth: 1, borderTopColor: colors.border },
    entry: { flexDirection: "row", alignItems: "center", gap: 12 },
    place: { width: 20, textAlign: "center", color: colors.muted, fontFamily: theme.font.heading, fontSize: 14 },
  }),
);
