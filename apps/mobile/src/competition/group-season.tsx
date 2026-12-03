import { useEffect, useMemo, useRef } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Stack, router, useNavigation } from "expo-router";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { PlayerRating } from "@padelaso/domain/elo";
import {
  DELETED_PLAYER_LABEL,
  SEASON_COPY,
  correctedLabel,
  daysLeft,
  formatLocalDay,
  graceBanner,
  nextPositionText,
  ordinal,
  plural,
  rankMovementCopy,
  seasonName,
  seasonShortName,
  standingRecordLine,
  standingsHeading,
} from "@padelaso/domain/season-copy";
import {
  buildSeasonOptions,
  seasonResult,
  selectedSeasonId,
  type SeasonOption,
} from "@padelaso/domain/season-lifecycle";
import { PODIUM_MEDALS, RECAP_COPY, seasonAwardNotes, seasonRecapLine } from "@padelaso/domain/season-recap";
import {
  getLocalDate,
  getNextPosition,
  getSeasonMatches,
  getStandingsMovement,
  seasonKeyOf,
  seasonStandingRows,
  type SeasonStandingRow,
} from "@padelaso/domain/seasons";
import { Action, Body, Card, Heading, Screen, styles as ui } from "../components/ui";
import { useAuth } from "../auth/provider";
import { theme } from "../theme";
import { es } from "../strings";
import { EloLink } from "./elo";
import { HallOfFameLink, MyAwardProgress, SeasonAwardsSection, SeasonPodiumCard, ShareSeasonButton } from "./season-awards";
import { SeasonSelector, SeasonStatusChip } from "./season-selector";
import { useGroupSeason, type GroupSeasonData } from "./use-group-season";

/**
 * `season`: the selected quarter («2026-Q1»), kept in the route's `temporada`
 * param so links and the Hall of Fame can open one; null for the current one.
 */
export function GroupSeasonScreen({ id, season }: { id: string; season?: string | null }) {
  // This screen's own route: a late update must not change another screen's params.
  const navigation = useNavigation<{ setParams(params: { temporada: string }): void }>();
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
        {/* The Elo screen loads on its own and checks membership itself. */}
        <EloLink groupId={id} />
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
      <SeasonView
        data={state.data}
        seasonKey={season ?? null}
        onSelectSeason={(key) => navigation.setParams({ temporada: key ?? "" })}
        refreshing={refreshing}
        onRefresh={refresh}
      />
      <EloLink groupId={group.id} />
    </Screen>
  );
}

/** What the selected season's card and table show, from one load. Null without that season. */
function seasonView(data: GroupSeasonData, options: SeasonOption[], seasonId: string | undefined, userId: string | undefined) {
  const season = options.find((option) => option.season.id === seasonId)?.season;
  if (!season) return null;
  const key = seasonKeyOf(season);
  // A closed season shows its finalized result: the latest snapshot version.
  const { standings, final, versions } = seasonResult(season, data.tables, data.snapshots);
  const awards = final ? final.awards : (data.awards.find((entry) => entry.season === key)?.awards ?? []);
  const myPlayerId = data.players.find((player) => userId && player.userId === userId)?.id ?? null;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;
  return {
    season,
    final,
    // From the picker's options, as the web does: a closing quarter before the group's first match has no banner.
    closing: options.find((option) => option.season.status === "closing")?.season,
    standings,
    awards,
    notes: seasonAwardNotes(versions, Boolean(final), season.timezone),
    // Only a final result has a recap line, so the season's matches are counted only then.
    recap: final
      ? seasonRecapLine(getSeasonMatches(data.matches, { timeZone: season.timezone, season: key }).length, standings.length)
      : undefined,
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
    myHint: mine && season.status !== "closed" ? getNextPosition(standings, mine.playerId) : null,
  };
}

/** The Temporada tab as the web shows it (MAR-236 §4): the picker, the season card and its table. */
function SeasonView({
  data,
  seasonKey,
  onSelectSeason,
  refreshing,
  onRefresh,
}: {
  data: GroupSeasonData;
  seasonKey: string | null;
  onSelectSeason: (seasonKey: string | null) => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const userId = useAuth().state.session?.user.id;
  const options = useMemo(() => buildSeasonOptions(data.seasons, data.tables), [data]);
  const chosenId = seasonKey
    ? options.find((option) => option.selectable && seasonKeyOf(option.season) === seasonKey)?.season.id
    : undefined;
  const seasonId = selectedSeasonId(options, chosenId ?? null);
  // A season this load doesn't list may be newer than it (the Hall of Fame read
  // the seasons later), so the data is reloaded once first. If the season is
  // still missing (a refresh dropped it, an old link), the current one stands
  // in and the choice is forgotten so a later refresh can't jump back to it.
  const dropped = seasonKey !== null && chosenId === undefined;
  const reloadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!dropped || refreshing) return;
    if (reloadedFor.current !== seasonKey) {
      reloadedFor.current = seasonKey;
      onRefresh();
    } else onSelectSeason(null);
  }, [dropped, refreshing, seasonKey, onRefresh, onSelectSeason]);
  const select = (id: string) => {
    const option = options.find((candidate) => candidate.season.id === id);
    if (option) onSelectSeason(seasonKeyOf(option.season));
  };
  // Derived once per load and season: movement replays the season's matches.
  const view = useMemo(() => seasonView(data, options, seasonId, userId), [data, options, seasonId, userId]);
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
  const { season, final, closing, standings, awards, notes, recap, rows, players, ratings, movement, myPlayerId, mine, myHint } = view;
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? DELETED_PLAYER_LABEL;
  const remaining = season.status === "active" ? daysLeft(season) : null;
  const corrected = correctedLabel(season);
  const canOpenClosing =
    closing && season.id !== closing.id && options.some((option) => option.selectable && option.season.id === closing.id);

  return (
    <>
      <SeasonSelector options={options} selectedId={season.id} onSelect={select} />

      {closing && (season.status === "active" || season.id === closing.id) && (
        <View accessibilityRole="summary" style={styles.note}>
          <Body>{graceBanner(closing)}</Body>
          {canOpenClosing && (
            <Pressable
              accessibilityRole="button"
              onPress={() => select(closing.id)}
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            >
              <Text style={styles.linkText}>Ver {seasonShortName(closing)}</Text>
            </Pressable>
          )}
        </View>
      )}
      <Card>
        <View style={styles.titleRow}>
          <Heading>{seasonName(season)}</Heading>
          <SeasonStatusChip season={season} />
        </View>
        <Text style={[styles.small, styles.muted]}>
          Del {formatLocalDay(season.startsOn)} al {formatLocalDay(season.endsOn)}
          {remaining != null && ` · Quedan ${plural(remaining, "día", "días")}`}
        </Text>
        {corrected && <Text style={[styles.small, styles.muted]}>{corrected}</Text>}
        <Body>{SEASON_COPY.pointsShort}</Body>
      </Card>

      {season.status === "closed" && !final && standings.length > 0 && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body>{RECAP_COPY.notFinalYet}</Body>
        </View>
      )}

      {(final || (season.status === "closing" && standings.length > 0)) && (
        <SeasonPodiumCard
          season={season}
          standings={standings}
          awards={awards}
          nameOf={nameOf}
          recap={recap}
          notes={notes.podiumNotes}
          share={final ? <ShareSeasonButton groupId={data.group.id} season={season} /> : undefined}
        />
      )}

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
          {season.status !== "closed" && <MyAwardProgress standing={mine} />}
        </View>
      )}

      {standings.length === 0 ? (
        <EmptySeason players={data.players} />
      ) : (
        <View style={styles.list}>
          <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.section]}>
            {standingsHeading(season.status, Boolean(final))}
          </Text>
          {rows.map((row) => (
            <StandingRow
              key={row.standing.playerId}
              row={row}
              player={players.get(row.standing.playerId)}
              rating={ratings.get(row.standing.playerId)}
              movement={movement.get(row.standing.playerId)}
              isMe={row.standing.playerId === myPlayerId}
              onPress={
                players.has(row.standing.playerId)
                  ? () =>
                      router.push({
                        pathname: "/groups/[id]/players/[playerId]",
                        params: { id: data.group.id, playerId: row.standing.playerId },
                      })
                  : undefined
              }
            />
          ))}
          {rows.some((row) => row.tiebreak) && (
            <Text style={[styles.small, styles.muted]}>{SEASON_COPY.tiebreakExplainer}</Text>
          )}
        </View>
      )}

      {standings.length > 0 && (season.status !== "closed" || final) && (
        <SeasonAwardsSection
          season={season}
          awards={awards}
          nameOf={nameOf}
          today={getLocalDate(new Date(), season.timezone)}
          correctedNotes={notes.correctedNotes}
          correctedWeekNotes={notes.correctedWeekNotes}
          retroactiveNote={notes.retroactiveNote}
        />
      )}

      <HallOfFameLink groupId={data.group.id} />
    </>
  );
}

function StandingRow({
  row: { standing, shared, tiebreak },
  player,
  rating,
  movement,
  isMe,
  onPress,
}: {
  row: SeasonStandingRow;
  player: PlayerSummary | undefined;
  rating: PlayerRating | undefined;
  movement: number | null | undefined;
  isMe: boolean;
  /** Opens the player's Elo card; absent for a deleted player. */
  onPress?: () => void;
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
    // Spoken signs: a bare «-4» can be read as «guion 4».
    `Diferencia de juegos: ${spokenSigned(standing.gameDifference)}`,
    rating ? `Nivel Elo ${Math.round(rating.rating)}` : null,
    `${standing.points} ${SEASON_COPY.pointsName}`,
    tiebreak ? "Decide el desempate" : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={spoken}
      accessibilityHint={onPress ? "Abre su nivel Elo" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [ui.card, styles.row, medal && styles.podium, isMe && styles.mine, pressed && styles.pressed]}
    >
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
    </Pressable>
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
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { color: theme.color.accent, fontFamily: theme.font.body, fontSize: 17, fontWeight: "600" },
  pressed: { opacity: 0.75 },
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

/** «más 4», «menos 4» or «0», for a screen reader. */
function spokenSigned(value: number): string {
  return value > 0 ? `más ${value}` : value < 0 ? `menos ${-value}` : "0";
}
