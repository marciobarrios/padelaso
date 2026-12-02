import { RefreshControl, StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { PlayerRating } from "@padelaso/domain/elo";
import {
  SEASON_COPY,
  SEASON_STATUS_LABEL,
  correctedLabel,
  daysLeft,
  formatLocalDay,
  formatSigned,
  graceBanner,
  nextPositionText,
  ordinal,
  plural,
  seasonName,
} from "@padelaso/domain/season-copy";
import { PODIUM_MEDALS } from "@padelaso/domain/season-recap";
import {
  getNextPosition,
  getRankMovement,
  getSeasonMatches,
  seasonKeyOf,
  seasonStandingRows,
  type SeasonStandingRow,
} from "@padelaso/domain/seasons";
import { Action, Body, Card, Heading, Screen } from "../components/ui";
import { useAuth } from "../auth/provider";
import { theme } from "../theme";
import { es } from "../strings";
import { useGroupSeason, type GroupSeasonData } from "./use-group-season";

export function GroupSeasonScreen({ id }: { id: string }) {
  const { state, refreshing, refresh, retry } = useGroupSeason(id);
  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={refresh}
      tintColor={theme.color.accent}
      colors={[theme.color.accent]}
    />
  );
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
        <Stack.Screen options={{ title: es.group }} />
        <Body>{es.seasonFailed}</Body>
        <Action label={es.retry} onPress={retry} />
      </Screen>
    );
  const { group } = state.data;
  return (
    <Screen refreshControl={refreshControl}>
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

/** The current season as the web Temporada tab shows it (MAR-236 §4). */
function CurrentSeason({ data }: { data: GroupSeasonData }) {
  const { state } = useAuth();
  if (!data.seasons.seasonsEnabled)
    return (
      <Card>
        <Body>{SEASON_COPY.disabledNotice}</Body>
      </Card>
    );
  // Reading the seasons rolls them over, so the current quarter is always active.
  const season = data.seasons.seasons.find((s) => s.status === "active");
  if (!season)
    return (
      <Card>
        <Body>{es.seasonFailed}</Body>
      </Card>
    );
  const key = seasonKeyOf(season);
  const closing = data.seasons.seasons.find((s) => s.status === "closing");
  const standings = data.tables.find((table) => table.season === key)?.standings ?? [];
  const players = new Map(data.players.map((player) => [player.id, player]));
  const ratings = new Map(data.ratings.map((rating) => [rating.playerId, rating]));
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? es.deletedPlayer;
  // As on web: players the stored table leaves out (deleted) are left out of
  // the replay too, so movement matches the ranks shown.
  const seasonMatches = getSeasonMatches(data.matches, { timeZone: season.timezone, season: key });
  const listed = new Set(standings.map((standing) => standing.playerId));
  const deletedPlayers = new Map(
    seasonMatches
      .flatMap((match) => [...match.team1, ...match.team2])
      .filter((playerId) => !listed.has(playerId))
      .map((playerId) => [playerId, season.startsAt]),
  );
  const movement = getRankMovement(seasonMatches, { timeZone: season.timezone, season: key, deletedPlayers });
  const userId = state.session?.user.id;
  const myPlayerId = data.players.find((player) => userId && player.userId === userId)?.id ?? null;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;
  const myHint = mine ? getNextPosition(standings, mine.playerId) : null;
  const remaining = daysLeft(season);
  const rows = seasonStandingRows(standings);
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
        <View style={[styles.card, styles.mine]}>
          <Text style={styles.body}>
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

function movementLabel(delta: number | null | undefined) {
  if (delta == null || delta === 0) return null;
  const places = Math.abs(delta) === 1 ? "puesto" : "puestos";
  return {
    text: `${delta > 0 ? "▲" : "▼"}${Math.abs(delta)}`,
    spoken: `${delta > 0 ? "Sube" : "Baja"} ${Math.abs(delta)} ${places} en la última jornada`,
    up: delta > 0,
  };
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
  const moved = movementLabel(movement);
  const name = player?.name ?? es.deletedPlayer;
  const record = `${standing.wins}V ${standing.draws}E ${standing.losses}D · ${plural(standing.matches, "partido", "partidos")} · ${formatSigned(standing.gameDifference)} juegos`;
  const elo = rating ? `Nivel Elo ${Math.round(rating.rating)}` : null;
  const spoken = [
    `Puesto ${standing.rank}${shared ? ", empatado" : ""}`,
    `${name}${isMe ? ", tú" : ""}`,
    moved?.spoken,
    `${plural(standing.wins, "victoria", "victorias")}, ${plural(standing.draws, "empate", "empates")}, ${plural(standing.losses, "derrota", "derrotas")}`,
    plural(standing.matches, "partido", "partidos"),
    `diferencia de juegos ${standing.gameDifference}`,
    elo,
    `${standing.points} ${SEASON_COPY_POINTS}`,
    tiebreak ? "Decide el desempate" : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <View accessible accessibilityLabel={spoken} style={[styles.card, styles.row, medal && styles.podium, isMe && styles.mine]}>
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
          {record}
          {elo && ` · ${elo}`}
        </Text>
        {tiebreak && <Text style={[styles.small, styles.muted]}>desempate</Text>}
      </View>
      <Text style={styles.points}>
        {standing.points} <Text style={[styles.small, styles.muted]}>pts</Text>
      </Text>
    </View>
  );
}

const SEASON_COPY_POINTS = "puntos de temporada";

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
          accessibilityLabel={`Sin puesto. ${player.name}. 0 ${SEASON_COPY_POINTS}`}
          style={[styles.card, styles.row]}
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
  card: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.border,
    borderWidth: 1,
    borderRadius: theme.radius,
    padding: theme.space.md,
    gap: theme.space.xs,
  },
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
  body: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 26 },
  small: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: theme.color.muted },
});
