import { useMemo } from "react";
import { RefreshControl, StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { PlayerRating } from "@padelaso/domain/elo";
import {
  DELETED_PLAYER_LABEL,
  SEASON_COPY,
  SEASON_STATUS_LABEL,
  correctedLabel,
  daysLeft,
  formatLocalDay,
  graceBanner,
  nextPositionText,
  ordinal,
  plural,
  rankMovementCopy,
  seasonName,
  standingRecordLine,
} from "@padelaso/domain/season-copy";
import { buildSeasonOptions, defaultSeasonId } from "@padelaso/domain/season-lifecycle";
import { PODIUM_MEDALS } from "@padelaso/domain/season-recap";
import {
  getNextPosition,
  getStandingsMovement,
  seasonKeyOf,
  seasonStandingRows,
  type SeasonStandingRow,
} from "@padelaso/domain/seasons";
import { Action, Body, Card, Heading, Screen, styles as ui } from "../components/ui";
import { useAuth } from "../auth/provider";
import { theme } from "../theme";
import { es } from "../strings";
import { useGroupSeason, type GroupSeasonData } from "./use-group-season";

export function GroupSeasonScreen({ id }: { id: string }) {
  const { state, refreshing, refresh, retry } = useGroupSeason(id);
  if (state.status === "loading")
    return (
      <Screen>
        <Body>{es.loadingSeason}</Body>
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Stack.Screen options={{ title: es.group }} />
        <Body>{es.missingGroup}</Body>
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{es.seasonFailed}</Body>
        <Action label={es.retry} onPress={retry} />
      </Screen>
    );
  const { group } = state.data;
  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          tintColor={theme.color.accent}
          colors={[theme.color.accent]}
        />
      }
    >
      <Stack.Screen options={{ title: `${group.emoji} ${group.name}` }} />
      {state.stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body muted>{es.seasonStale}</Body>
        </View>
      )}
      <CurrentSeason data={state.data} />
    </Screen>
  );
}

/** What the current season card and table show, from one load. Null without a current season. */
function currentSeasonView(data: GroupSeasonData, userId: string | undefined) {
  // The web picker's default: reading the seasons rolls them over, so it is the active quarter.
  const options = buildSeasonOptions(data.seasons, data.tables);
  const selected = defaultSeasonId(options);
  const season = options.find((option) => option.season.id === selected)?.season;
  if (!season) return null;
  const key = seasonKeyOf(season);
  const standings = data.tables.find((table) => table.season === key)?.standings ?? [];
  const myPlayerId = data.players.find((player) => userId && player.userId === userId)?.id ?? null;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;
  return {
    season,
    closing: data.seasons.seasons.find((s) => s.status === "closing"),
    standings,
    rows: seasonStandingRows(standings),
    players: new Map(data.players.map((player) => [player.id, player])),
    ratings: new Map(data.ratings.map((rating) => [rating.playerId, rating])),
    movement: getStandingsMovement(data.matches, standings, {
      timeZone: season.timezone,
      season: key,
      startsAt: season.startsAt,
    }),
    myPlayerId,
    mine,
    myHint: mine ? getNextPosition(standings, mine.playerId) : null,
  };
}

/** The current season as the web Temporada tab shows it (MAR-236 §4). */
function CurrentSeason({ data }: { data: GroupSeasonData }) {
  const userId = useAuth().state.session?.user.id;
  // Derived once per load: movement replays the season's matches.
  const view = useMemo(() => currentSeasonView(data, userId), [data, userId]);
  if (!data.seasons.seasonsEnabled)
    return (
      <Card>
        <Body>{SEASON_COPY.disabledNotice}</Body>
      </Card>
    );
  if (!view)
    return (
      <Card>
        <Body>{es.seasonFailed}</Body>
      </Card>
    );
  const { season, closing, standings, rows, players, ratings, movement, myPlayerId, mine, myHint } = view;
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? DELETED_PLAYER_LABEL;
  const remaining = daysLeft(season);
  const corrected = correctedLabel(season);

  return (
    <>
      {closing && (
        <View accessibilityRole="summary" style={styles.note}>
          <Body>{graceBanner(closing)}</Body>
        </View>
      )}
      <Card>
        <View style={styles.titleRow}>
          <Heading>{seasonName(season)}</Heading>
          <Text style={[styles.small, styles.chip]}>{SEASON_STATUS_LABEL[season.status]}</Text>
        </View>
        <Text style={[styles.small, styles.muted]}>
          Del {formatLocalDay(season.startsOn)} al {formatLocalDay(season.endsOn)}
          {remaining != null && ` · Quedan ${plural(remaining, "día", "días")}`}
        </Text>
        {corrected && <Text style={[styles.small, styles.muted]}>{corrected}</Text>}
        <Body>{SEASON_COPY.pointsShort}</Body>
      </Card>

      {mine && (
        <View style={[ui.card, styles.mine]}>
          <Text style={ui.body}>
            <Text style={styles.you}>{es.you} </Text>
            {ordinal(mine.rank)} · {mine.points} pts
            {myHint && ` · ${nextPositionText(myHint, nameOf)}`}
          </Text>
          {myHint?.kind === "gap" && myHint.points <= 3 && (
            <Text style={[styles.small, styles.muted]}>{SEASON_COPY.oneWinGap}</Text>
          )}
        </View>
      )}

      {standings.length === 0 ? (
        <EmptySeason players={data.players} />
      ) : (
        <View style={styles.list}>
          <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.section]}>
            {es.seasonStandings}
          </Text>
          {rows.map((row) => (
            <StandingRow
              key={row.standing.playerId}
              row={row}
              player={players.get(row.standing.playerId)}
              rating={ratings.get(row.standing.playerId)}
              movement={movement.get(row.standing.playerId)}
              isMe={row.standing.playerId === myPlayerId}
            />
          ))}
          {rows.some((row) => row.tiebreak) && (
            <Text style={[styles.small, styles.muted]}>{SEASON_COPY.tiebreakExplainer}</Text>
          )}
        </View>
      )}
    </>
  );
}

function StandingRow({
  row: { standing, shared, tiebreak },
  player,
  rating,
  movement,
  isMe,
}: {
  row: SeasonStandingRow;
  player: PlayerSummary | undefined;
  rating: PlayerRating | undefined;
  movement: number | null | undefined;
  isMe: boolean;
}) {
  const medal = standing.rank <= 3 ? PODIUM_MEDALS[standing.rank - 1] : null;
  const moved = rankMovementCopy(movement);
  const name = player?.name ?? DELETED_PLAYER_LABEL;
  const spoken = [
    `Puesto ${standing.rank}${shared ? ", empatado" : ""}`,
    `${name}${isMe ? ", tú" : ""}`,
    moved?.spoken,
    `${plural(standing.wins, "victoria", "victorias")}, ${plural(standing.draws, "empate", "empates")}, ${plural(standing.losses, "derrota", "derrotas")}`,
    plural(standing.matches, "partido", "partidos"),
    `diferencia de juegos ${standing.gameDifference}`,
    rating ? `Nivel Elo ${Math.round(rating.rating)}` : null,
    `${standing.points} ${SEASON_COPY.pointsName}`,
    tiebreak ? "Decide el desempate" : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <View accessible accessibilityLabel={spoken} style={[ui.card, styles.row, medal && styles.podium, isMe && styles.mine]}>
      <View style={styles.rank}>
        <Text style={styles.rankText}>{standing.rank}</Text>
        {medal && <Text style={styles.small}>{medal}</Text>}
      </View>
      <Text style={styles.emoji}>{player?.emoji ?? "👤"}</Text>
      <View style={styles.middle}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={2}>
            {name}
          </Text>
          {isMe && <Text style={styles.you}>{es.you}</Text>}
          {moved && <Text style={[styles.small, moved.up ? styles.up : styles.muted]}>{moved.text}</Text>}
        </View>
        <Text style={[styles.small, styles.muted]}>
          {standingRecordLine(standing, rating?.rating)}
        </Text>
        {tiebreak && <Text style={[styles.small, styles.muted]}>desempate</Text>}
      </View>
      <Text style={styles.points}>
        {standing.points} <Text style={[styles.small, styles.muted]}>pts</Text>
      </Text>
    </View>
  );
}

/** `low.data`: everyone at 0 pts, alphabetical, rank «—». */
function EmptySeason({ players }: { players: PlayerSummary[] }) {
  const sorted = [...players].sort((a, b) => a.name.localeCompare(b.name, "es"));
  return (
    <View style={styles.list}>
      <View style={styles.note}>
        <Body>{SEASON_COPY.lowData}</Body>
      </View>
      {sorted.map((player) => (
        <View
          key={player.id}
          accessible
          accessibilityLabel={`Sin puesto. ${player.name}. 0 ${SEASON_COPY.pointsName}`}
          style={[ui.card, styles.row]}
        >
          <View style={styles.rank}>
            <Text style={styles.rankText}>—</Text>
          </View>
          <Text style={styles.emoji}>{player.emoji}</Text>
          <View style={styles.middle}>
            <Text style={styles.name} numberOfLines={1}>
              {player.name}
            </Text>
          </View>
          <Text style={styles.points}>
            0 <Text style={[styles.small, styles.muted]}>pts</Text>
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius,
    padding: theme.space.md,
  },
  mine: { borderColor: theme.color.accent, borderWidth: 2 },
  podium: { backgroundColor: "#232a1b" },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
  },
  chip: {
    color: theme.color.onAccent,
    backgroundColor: theme.color.accent,
    borderRadius: 999,
    overflow: "hidden",
    paddingHorizontal: theme.space.sm,
    paddingVertical: 2,
  },
  list: { gap: theme.space.sm },
  section: { textTransform: "uppercase", letterSpacing: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    padding: theme.space.sm + 4,
  },
  rank: { width: 28, alignItems: "center" },
  rankText: {
    color: theme.color.muted,
    fontFamily: theme.font.heading,
    fontSize: 18,
    fontVariant: ["tabular-nums"],
  },
  emoji: { fontSize: 22 },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.space.xs + 2 },
  name: {
    flexShrink: 1,
    color: theme.color.text,
    fontFamily: theme.font.body,
    fontSize: 16,
    fontWeight: "600",
  },
  you: {
    color: theme.color.accent,
    fontFamily: theme.font.body,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  up: { color: theme.color.accent },
  points: {
    color: theme.color.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  small: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: theme.color.muted },
});
