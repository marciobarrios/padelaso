import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import { shownElo } from "@padelaso/domain/elo-display";
import { currentSeasonStandings } from "@padelaso/domain/season-lifecycle";
import { ordinal } from "@padelaso/domain/season-copy";
import { calculatePlayerStats, getCountedMatches } from "@padelaso/domain/stats";
import { useMessage } from "../i18n/message";
import { theme } from "../theme";
import type { GroupSeasonState } from "./use-group-season";

/**
 * Inicio's header boxes, as on the web: the viewer's place this season, Elo
 * rating, winning streak and win rate. Nothing for a viewer without a player
 * in the group, or until the group's season data has loaded.
 */
export function HomeStats({ state, userId }: { state: GroupSeasonState; userId: string }) {
  const t = useTranslations("matches.home.mine");
  const format = useFormatter();
  const m = useMessage();
  // Equal boxes in one row only have room for their labels up to the default text size.
  const wrap = useWindowDimensions().fontScale > 1;
  if (state.status !== "ready") return null;
  const data = state.data;
  const me = data.players.find((player) => player.userId === userId);
  if (!me) return null;

  const stats = calculatePlayerStats(me.id, getCountedMatches(data.matches));
  const current = currentSeasonStandings(data.seasons, data.tables);
  const place = current?.standings.find((standing) => standing.playerId === me.id)?.rank;
  const rating = data.ratings.find((entry) => entry.playerId === me.id);

  const boxes = [
    ...(current ? [{ label: t("season"), value: place ? m(ordinal(place)) : "—" }] : []),
    { label: t("elo"), value: rating ? format.number(shownElo(rating.rating)) : "—" },
    { label: t("streak"), value: format.number(Math.max(stats.currentStreak, 0)) },
    { label: t("winRate"), value: stats.matches ? format.number(stats.winRate, { style: "percent" }) : "—" },
  ];

  return (
    <View style={[styles.row, wrap && styles.rowWrapped]}>
      {boxes.map(({ label, value }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}: ${value}`}
          style={[styles.box, wrap ? styles.boxWrapped : styles.boxEqual]}
        >
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </Text>
          <Text style={styles.label} numberOfLines={wrap ? undefined : 1}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, marginTop: 14 },
  rowWrapped: { flexWrap: "wrap" },
  // Narrower sides than `box`, so «Temporada» is whole on a 360 dp wide phone.
  boxEqual: { flex: 1, minWidth: 0, paddingHorizontal: 4 },
  // As wide as its text; the ones that don't fit go to the next row.
  boxWrapped: { flexGrow: 1, maxWidth: "100%" },
  box: {
    backgroundColor: "#ffffff1f",
    borderColor: "#ffffff59",
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  value: { color: "white", fontFamily: theme.font.heading, fontSize: 24, fontVariant: ["tabular-nums"] },
  label: { color: "#e6ecff", fontFamily: theme.font.body, fontSize: 12 },
});
