import { StyleSheet, Text, View } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { Ball } from "../components/ball";
import { Body, useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles } from "../theme";
import { PlayerLink, StatsHeading, useStyles as useSharedStyles } from "./shared";
import type { StatsView } from "./stats-view";

type Players = ReadonlyMap<string, PlayerSummary>;

/** The players with these ids; empty when one has been deleted, as those pairs aren't shown. */
function everyPlayer(ids: readonly string[], players: Players) {
  const found = ids.flatMap((id) => players.get(id) ?? []);
  return found.length === ids.length ? found : [];
}

/** «Parejas», as on the web: each pair's record, then Rivalidades. */
export function Pairs({
  groupId,
  view,
  players,
  selectedPlayer,
}: {
  groupId: string;
  view: StatsView;
  players: Players;
  selectedPlayer: string | null;
}) {
  const ui = useUIStyles();
  const shared = useSharedStyles();
  const styles = useStyles();
  const t = useTranslations("stats.pairs");
  const format = useFormatter();
  // Pairs with a deleted player go before ranking, so the first and last shown are the best and worst.
  const pairs = view.pairs.flatMap((pair) => {
    const pairPlayers = everyPlayer([pair.player1Id, pair.player2Id], players);
    return pairPlayers.length ? [{ pair, pairPlayers }] : [];
  });
  const rivalries = view.rivalries.flatMap((rivalry) => {
    const first = everyPlayer(rivalry.pair1, players);
    const second = everyPlayer(rivalry.pair2, players);
    return first.length && second.length ? [{ rivalry, first, second }] : [];
  });
  // Filtered by one player: their best partner first, their worst last.
  const compared = selectedPlayer !== null && pairs.length > 1;
  return (
    <>
      <View style={shared.section}>
        <StatsHeading>{t("ranking")}</StatsHeading>
        {pairs.length === 0 && (
          <>
            <Ball />
            <Body muted>{t("empty")}</Body>
          </>
        )}
        {pairs.map(({ pair, pairPlayers }, index) => {
          const best = compared && index === 0;
          const worst = compared && index === pairs.length - 1;
          const muted = best ? shared.onSunMuted : shared.muted;
          const { currentStreak } = pair;
          return (
            <View
              key={`${pair.player1Id}-${pair.player2Id}`}
              style={[ui.card, styles.pair, best && shared.highlighted, worst && styles.worst]}
            >
              <Text style={[styles.place, muted]}>{index + 1}</Text>
              <View style={shared.middle}>
                <View style={styles.names}>
                  {pairPlayers.map((player) => (
                    <PlayerLink key={player.id} groupId={groupId} player={player} onSun={best} />
                  ))}
                </View>
                <Text style={[shared.small, muted]}>
                  {t("record", { wins: pair.wins, losses: pair.losses, matches: pair.matches })}
                </Text>
              </View>
              <View style={shared.figure}>
                <Text style={[styles.winRate, best && shared.onSun]}>
                  {format.number(pair.winRate, { style: "percent" })}
                </Text>
                {currentStreak !== 0 && (
                  <Text style={[shared.small, best ? shared.onSun : currentStreak > 0 ? shared.up : shared.down]}>
                    {currentStreak > 0 ? "🔥" : "💀"} {t("streak", { count: Math.abs(currentStreak) })}
                  </Text>
                )}
              </View>
            </View>
          );
        })}
      </View>

      {rivalries.length > 0 && (
        <View style={shared.section}>
          <StatsHeading>{t("rivalries")}</StatsHeading>
          {rivalries.slice(0, 10).map(({ rivalry, first, second }) => {
            const total = rivalry.pair1Wins + rivalry.pair2Wins;
            const share = total > 0 ? rivalry.pair1Wins / total : 0.5;
            return (
              <View key={[...rivalry.pair1, ...rivalry.pair2].join(":")} style={[ui.card, styles.rivalry]}>
                <View style={styles.rivals}>
                  <View style={styles.team}>
                    {first.map((player) => (
                      <PlayerLink key={player.id} groupId={groupId} player={player} size="xs" />
                    ))}
                  </View>
                  <Text style={[shared.small, shared.muted, styles.score]}>
                    {rivalry.pair1Wins} - {rivalry.pair2Wins}
                  </Text>
                  <View style={styles.team}>
                    {second.map((player) => (
                      <PlayerLink key={player.id} groupId={groupId} player={player} size="xs" />
                    ))}
                  </View>
                </View>
                <View style={styles.bar}>
                  <View style={[styles.barFirst, { flex: share }]} />
                  <View style={[styles.barSecond, { flex: 1 - share }]} />
                </View>
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    pair: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
    worst: { borderColor: colors.danger },
    place: { width: 24, textAlign: "center", fontFamily: theme.font.heading, fontSize: 18, fontVariant: ["tabular-nums"] },
    names: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8 },
    winRate: { color: colors.accent, fontFamily: theme.font.heading, fontSize: 18, lineHeight: 24, fontVariant: ["tabular-nums"] },
    rivalry: { gap: 8, padding: 12 },
    rivals: { flexDirection: "row", alignItems: "center", gap: 8 },
    team: { flex: 1, minWidth: 0, alignItems: "flex-start" },
    score: { fontFamily: theme.font.bold },
    bar: { flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden" },
    barFirst: { backgroundColor: colors.accent },
    barSecond: { backgroundColor: colors.danger },
  }),
);
