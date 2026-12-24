import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { currentSeasonStandings } from "@padelaso/domain/season-lifecycle";
import { daysLeft, nextPositionText, ordinal, seasonName } from "@padelaso/domain/season-copy";
import { getNextPosition, getSeasonMatches, seasonKeyOf } from "@padelaso/domain/seasons";
import type { PlayerSummary } from "@padelaso/data/queries";
import { Avatar } from "../components/avatar";
import { Card, useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";
import { SeasonChallengeProgress } from "./season-challenge-progress";
import type { GroupSeasonData } from "./use-group-season";

/**
 * Inicio's season card, as on the web (MAR-236 §4.13): the current quarter, days
 * left, the viewer's place with a yellow «TÚ» and the next-position hint, the
 * group's challenge (MAR-778), and «VER CLASIFICACIÓN →» to the Stats tab. A viewer without a player in the group
 * sees the top three. Nothing when the group has seasons turned off.
 */
export function HomeSeasonCard({ data, userId }: { data: GroupSeasonData; userId: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("seasons");
  const common = useTranslations("common");
  const format = useFormatter();
  const m = useMessage();
  const stacked = useStacked();
  const current = currentSeasonStandings(data.seasons, data.tables);
  if (!current) return null;

  const { season, standings } = current;
  const remaining = daysLeft(season);
  const key = seasonKeyOf(season);
  const nameOf = (playerId: string) =>
    data.players.find((player) => player.id === playerId)?.name ?? common("deletedPlayer");
  const myPlayerId = data.players.find((player) => player.userId === userId)?.id;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;
  const next = mine ? getNextPosition(standings, mine.playerId) : null;
  const points = (value: number) => `${format.number(value)} ${t("pointsUnit")}`;

  return (
    <Card>
      <View style={[styles.titleRow, stacked && styles.titleStacked]}>
        <WholeWords accessibilityRole="header" label={m(seasonName(season))} style={styles.title} />
        {remaining != null && <Text style={styles.days}>{t("home.daysLeftShort", { count: remaining })}</Text>}
      </View>
      {standings.length === 0 ? (
        <>
          <Text style={ui.body}>{t("lowData")}</Text>
          {/* §4.6: everyone at 0 pts, alphabetical, rank «—». */}
          <View style={styles.list}>
            {[...data.players]
              .sort((a, b) => a.name.localeCompare(b.name, "es"))
              .map((player) => (
                <PlaceRow key={player.id} player={player} place="—" placeLabel={t("noRank")} name={player.name} points={points(0)} />
              ))}
          </View>
        </>
      ) : myPlayerId ? (
        <View style={styles.row}>
          <Text style={styles.you}>{t("you").toUpperCase()}</Text>
          <Text style={[ui.body, styles.mine]}>
            {mine
              ? [m(ordinal(mine.rank)), points(mine.points), next && m(nextPositionText(next, nameOf))].filter(Boolean).join(" · ")
              : `${t("noRank")} · ${points(0)}`}
          </Text>
        </View>
      ) : (
        <View style={styles.list} accessibilityLabel={t("home.topThree")}>
          {standings.slice(0, 3).map((standing) => (
            <PlaceRow
              key={standing.playerId}
              player={data.players.find((player) => player.id === standing.playerId)}
              place={m(ordinal(standing.rank))}
              name={nameOf(standing.playerId)}
              points={points(standing.points)}
            />
          ))}
        </View>
      )}
      <SeasonChallengeProgress
        challenge={data.challenges.find((challenge) => challenge.season === key)}
        played={getSeasonMatches(data.matches, { timeZone: season.timezone, season: key }).length}
      />
      <Pressable
        accessibilityRole="link"
        onPress={() => router.navigate(`/groups/${data.group.id}`)}
        style={({ pressed }) => [styles.link, pressed && ui.pressed]}
      >
        <WholeWords label={`${t("home.viewStandings").toUpperCase()} →`} style={styles.linkText} />
      </Pressable>
    </Card>
  );
}

/** One line of the top three, or of everyone at 0 before a season's first match. */
function PlaceRow({
  player,
  place,
  placeLabel,
  name,
  points,
}: {
  player: PlayerSummary | undefined;
  place: string;
  /** What screen readers say for `place`, when it's a symbol. */
  placeLabel?: string;
  name: string;
  points: string;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const stacked = useStacked();
  const nameAndPoints = (
    <>
      <WholeWords label={name} numberOfLines={stacked ? undefined : 1} style={[ui.body, styles.name, stacked && styles.nameStacked]} />
      <Text style={ui.body}>{points}</Text>
    </>
  );
  return (
    <View style={styles.row} accessible accessibilityLabel={`${placeLabel ?? place}, ${name}, ${points}`}>
      <Text style={[ui.body, ui.muted, styles.place]}>{place}</Text>
      <Avatar emoji={player?.emoji ?? null} size="sm" />
      {/* At the large text sizes the points go under the name, which wraps instead of being cut. */}
      {stacked ? <View style={styles.stacked}>{nameAndPoints}</View> : nameAndPoints}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
    titleStacked: { flexDirection: "column", alignItems: "flex-start" },
    title: { flexShrink: 1, color: colors.text, fontFamily: theme.font.heading, fontSize: 22, lineHeight: 28 },
    days: {
      flexShrink: 0,
      overflow: "hidden",
      borderRadius: 99,
      paddingHorizontal: 8,
      paddingVertical: 3,
      backgroundColor: "#b9c8ff",
      color: colors.ink,
      fontFamily: theme.font.mono,
      fontSize: 11,
      fontVariant: ["tabular-nums"],
    },
    list: { gap: theme.space.xs },
    row: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
    place: { minWidth: 32, fontVariant: ["tabular-nums"] },
    stacked: { flex: 1, minWidth: 0 },
    name: { flex: 1, minWidth: 0, fontFamily: theme.font.bold },
    nameStacked: { flex: 0 },
    mine: { flex: 1, minWidth: 0, fontFamily: theme.font.bold, fontSize: 15, fontVariant: ["tabular-nums"] },
    you: {
      alignSelf: "flex-start",
      overflow: "hidden",
      borderRadius: 99,
      paddingHorizontal: 8,
      paddingVertical: 3,
      backgroundColor: colors.sun,
      color: colors.ink,
      fontFamily: theme.font.bold,
      fontSize: 12,
    },
    link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
    linkText: { color: colors.accent, fontFamily: theme.font.mono, fontSize: 12, letterSpacing: 0.6 },
  }),
);
