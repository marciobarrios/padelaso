import { TabFrame } from "../components/tab-frame";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, router, useFocusEffect, useNavigation } from "expo-router";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { PlayerRating } from "@padelaso/domain/elo";
import {
  correctedLabel,
  daysLeft,
  formatLocalDay,
  graceBanner,
  nextPositionText,
  ordinal,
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
import { PODIUM_MEDALS, seasonAwardNotes, seasonRecapLine } from "@padelaso/domain/season-recap";
import {
  getLocalDate,
  getNextPosition,
  getSeasonMatches,
  getStandingsMovement,
  seasonKeyOf,
  seasonStandingRows,
  type SeasonStandingRow,
} from "@padelaso/domain/seasons";
import { Action, Body, Card, GroupScreen, Heading, LoadingStatus, Screen, useStyles as useUIStyles } from "../components/ui";
import { useAuth } from "../auth/provider";
import { rememberGroup } from "../groups/active-group";
import { useGroupChange } from "../groups/group-changes";
import { GroupSettingsLink } from "../groups/group-settings";
import { MatchesLink } from "../matches/matches";
import { PlayersLink } from "../players/players";
import { theme, themedStyles } from "../theme";
import { useLocale, useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { StatsLink } from "../stats/stats-screen";
import { EloLink } from "./elo";
import { HallOfFameLink, MyAwardProgress, SeasonAwardsSection, SeasonPodiumCard, ShareSeasonButton } from "./season-awards";
import { ShareSeasonImageButton } from "./season-card";
import { SeasonSelector, SeasonStatusChip } from "./season-selector";
import { StatsPanel } from "./stats-panel";
import { useGroupSeason, type GroupSeasonData, type GroupStatsData } from "./use-group-season";

/**
 * `season`: the selected quarter («2026-Q1»), kept in the route's `temporada`
 * param so links and the Hall of Fame can open one; null for the current one.
 */
export function GroupSeasonScreen({ id, season }: { id: string; season?: string | null }) {
  // This screen's own route: a late update must not change another screen's params.
  const navigation = useNavigation<{ setParams(params: { temporada: string }): void }>();
  // Opening a group the person belongs to makes it their active group: after
  // creating or joining it, from a link, or from the account screen.
  const userId = useAuth().state.session?.user.id;
  // Saved while this screen shows, so a reply that lands while another screen
  // covers it (or after leaving) can't undo a group picked since.
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const { state, refreshing, refresh, retry } = useGroupSeason(id, setConfirmed);
  // Renamed or left in its settings: read again, so back shows the new name or that it's gone.
  useGroupChange(id, refresh);
  // A refresh that finds them no longer a member withdraws the confirmation.
  const member = state.status !== "missing";
  useFocusEffect(
    useCallback(() => {
      if (userId && confirmed && member) rememberGroup(userId, confirmed);
    }, [userId, confirmed, member]),
  );
  const t = useTranslations("native");
  const common = useTranslations("common");
  if (state.status === "loading")
    return (
      <TabFrame tab="stats" id={id}>
        <Screen><LoadingStatus label={t("season.loading")} /></Screen>
      </TabFrame>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Stack.Screen options={{ title: t("titles.group") }} />
        <Body>{t("season.missingGroup")}</Body>
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{t("season.failed")}</Body>
        <Action label={common("retry")} onPress={retry} />
        {/* The Elo screen loads on its own and checks membership itself. */}
        <EloLink groupId={id} />
        {/* Stats loads on its own and checks membership itself. */}
        <StatsLink groupId={id} />
        <MatchesLink groupId={id} />
        <PlayersLink groupId={id} />
        <GroupSettingsLink groupId={id} />
      </Screen>
    );
  const { group } = state.data;
  return (
    <TabFrame tab="stats" id={id} name={group.name}>
    <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <SeasonView
        data={state.data}
        seasonKey={season ?? null}
        onSelectSeason={(key) => navigation.setParams({ temporada: key ?? "" })}
        refreshing={refreshing}
        onRefresh={refresh}
      />
      <EloLink groupId={group.id} />
      <StatsLink groupId={group.id} />
      <MatchesLink groupId={group.id} />
      <PlayersLink groupId={group.id} />
      <GroupSettingsLink groupId={group.id} />
    </GroupScreen>
    </TabFrame>
  );
}

/** What the selected season's card and table show, from one load. Null without that season. */
function seasonView(
  data: GroupSeasonData,
  options: SeasonOption[],
  seasonId: string | undefined,
  userId: string | undefined,
  locale: string,
) {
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
    notes: seasonAwardNotes(versions, Boolean(final), season.timezone, locale),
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

/** One period across the three stats tabs. Keep shared season links in the route. */
function SeasonView({
  data,
  seasonKey,
  onSelectSeason,
  refreshing,
  onRefresh,
}: {
  data: GroupStatsData;
  seasonKey: string | null;
  onSelectSeason: (seasonKey: string | null) => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [history, setHistory] = useState(false);
  const userId = useAuth().state.session?.user.id;
  const t = useTranslations("native.season");
  const copy = useTranslations("seasons");
  const locale = useLocale();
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
    setHistory(id === "all");
    if (id === "all") return onSelectSeason(null);
    const option = options.find((candidate) => candidate.season.id === id);
    if (option) onSelectSeason(seasonKeyOf(option.season));
  };
  // Derived once per load and season: movement replays the season's matches.
  const view = useMemo(
    () => seasonView(data, options, seasonId, userId, locale),
    [data, options, seasonId, userId, locale],
  );
  const selected = history && !seasonKey ? null : view;
  return (
    <StatsPanel data={data} season={selected?.season}
      picker={data.seasons.seasonsEnabled && (
        <SeasonSelector options={options} selectedId={selected?.season.id} onSelect={select} />
      )}>
      {!data.seasons.seasonsEnabled ? <Body muted>{copy("disabledNotice")}</Body>
        : selected ? <SeasonDetails data={data} view={selected} options={options} select={select} />
        : !history ? <Body>{t("failed")}</Body> : <HallOfFameLink groupId={data.group.id} />}
    </StatsPanel>
  );
}

function SeasonDetails({ data, view, options, select }: {
  data: GroupSeasonData;
  view: NonNullable<ReturnType<typeof seasonView>>;
  options: SeasonOption[];
  select: (id: string) => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.season");
  const copy = useTranslations("seasons");
  const awardsCopy = useTranslations("awards");
  const common = useTranslations("common");
  const locale = useLocale();
  const m = useMessage();
  const { season, final, closing, standings, awards, notes, recap, rows, players, ratings, movement, myPlayerId, mine, myHint } = view;
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? common("deletedPlayer");
  const remaining = season.status === "active" ? daysLeft(season) : null;
  const corrected = correctedLabel(season, locale);
  const canOpenClosing =
    closing && season.id !== closing.id && options.some((option) => option.selectable && option.season.id === closing.id);

  return (
    <>

      {closing && (season.status === "active" || season.id === closing.id) && (
        <View accessibilityRole="summary" style={styles.note}>
          <Body>{m(graceBanner(closing, locale))}</Body>
          {canOpenClosing && (
            <Pressable
              accessibilityRole="button"
              onPress={() => select(closing.id)}
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            >
              <Text style={styles.linkText}>{t("view", { season: m(seasonShortName(closing)) })}</Text>
            </Pressable>
          )}
        </View>
      )}
      <Card>
        <View style={styles.titleRow}>
          <Heading>{m(seasonName(season))}</Heading>
          <SeasonStatusChip season={season} />
        </View>
        <Text style={[styles.small, styles.muted]}>
          {t("dates", { start: formatLocalDay(season.startsOn, locale), end: formatLocalDay(season.endsOn, locale) })}
          {remaining != null && ` · ${t("daysLeft", { count: remaining })}`}
        </Text>
        {corrected && <Text style={[styles.small, styles.muted]}>{m(corrected)}</Text>}
        <Body>{copy("pointsShort")}</Body>
      </Card>

      {season.status === "closed" && !final && standings.length > 0 && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body>{awardsCopy("notFinalYet")}</Body>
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
          share={
            final ? (
              <>
                <ShareSeasonImageButton groupId={data.group.id} season={season} />
                <ShareSeasonButton groupId={data.group.id} season={season} />
              </>
            ) : undefined
          }
        />
      )}

      {mine && (
        <View style={[ui.card, styles.mine]}>
          <Text style={ui.body}>
            <Text style={styles.you}>{t("you")} </Text>
            {m(ordinal(mine.rank))} · {t("points", { points: mine.points })}
            {myHint && ` · ${m(nextPositionText(myHint, nameOf))}`}
          </Text>
          {myHint?.kind === "gap" && myHint.points <= 3 && (
            <Text style={[styles.small, styles.muted]}>{copy("oneWinGap")}</Text>
          )}
          {season.status !== "closed" && <MyAwardProgress standing={mine} />}
        </View>
      )}

      {standings.length === 0 ? (
        <EmptySeason players={data.players} />
      ) : (
        <View style={styles.list}>
          <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.section]}>
            {m(standingsHeading(season.status, Boolean(final)))}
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
            <Text style={[styles.small, styles.muted]}>{copy("tiebreakExplainer")}</Text>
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
  const styles = useStyles();
  const ui = useUIStyles();
  const medal = standing.rank <= 3 ? PODIUM_MEDALS[standing.rank - 1] : null;
  const moved = rankMovementCopy(movement);
  const t = useTranslations("native");
  const copy = useTranslations("seasons");
  const common = useTranslations("common");
  const m = useMessage();
  const name = player?.name ?? common("deletedPlayer");
  const difference = standing.gameDifference;
  const spoken = [
    t(shared ? "season.spokenRankShared" : "season.spokenRank", { rank: standing.rank }),
    isMe ? t("season.spokenMe", { name }) : name,
    moved && m(moved.spoken),
    t("season.spokenRecord", { wins: standing.wins, draws: standing.draws, losses: standing.losses }),
    t("elo.matches", { count: standing.matches }),
    // Spoken signs: a bare «-4» can be read as «guion 4».
    difference > 0
      ? t("season.spokenGamesUp", { value: difference })
      : difference < 0
        ? t("season.spokenGamesDown", { value: -difference })
        : t("season.spokenGamesEven"),
    rating ? t("elo.rating", { rating: Math.round(rating.rating) }) : null,
    `${standing.points} ${copy("pointsName")}`,
    tiebreak ? t("season.spokenTiebreak") : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={spoken}
      accessibilityHint={onPress ? t("elo.playerHint") : undefined}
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
          {isMe && <Text style={styles.you}>{t("season.you")}</Text>}
          {moved && <Text style={[styles.small, moved.up ? styles.up : styles.muted]}>{moved.text}</Text>}
        </View>
        <Text style={[styles.small, styles.muted]}>
          {m(standingRecordLine(standing, rating?.rating))}
        </Text>
        {tiebreak && <Text style={[styles.small, styles.muted]}>{t("season.tiebreakTag")}</Text>}
      </View>
      <Text style={styles.points}>
        {standing.points} <Text style={[styles.small, styles.muted]}>{t("season.pointsUnit")}</Text>
      </Text>
    </Pressable>
  );
}

/** `low.data`: everyone at 0 pts, alphabetical, rank «—». */
function EmptySeason({ players }: { players: PlayerSummary[] }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.season");
  const copy = useTranslations("seasons");
  const sorted = [...players].sort((a, b) => a.name.localeCompare(b.name, "es"));
  return (
    <View style={styles.list}>
      <View style={styles.note}>
        <Body>{copy("lowData")}</Body>
      </View>
      {sorted.map((player) => (
        <View
          key={player.id}
          accessible
          accessibilityLabel={t("spokenUnranked", { name: player.name, pointsName: copy("pointsName") })}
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
            0 <Text style={[styles.small, styles.muted]}>{t("pointsUnit")}</Text>
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  note: {
    backgroundColor: colors.surface,
    borderRadius: theme.radius,
    padding: theme.space.md,
  },
  mine: { borderColor: colors.accent, borderWidth: 2 },
  podium: { backgroundColor: colors.podium },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
  },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { color: colors.accent, fontFamily: theme.font.body, fontSize: 17, fontWeight: "600" },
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
    color: colors.muted,
    fontFamily: theme.font.heading,
    fontSize: 18,
    fontVariant: ["tabular-nums"],
  },
  emoji: { fontSize: 22 },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.space.xs + 2 },
  name: {
    flexShrink: 1,
    color: colors.text,
    fontFamily: theme.font.body,
    fontSize: 16,
    fontWeight: "600",
  },
  you: {
    color: colors.accent,
    fontFamily: theme.font.body,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  up: { color: colors.accent },
  points: {
    color: colors.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: colors.muted },
}));
