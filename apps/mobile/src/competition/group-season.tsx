import { TabFrame } from "../components/tab-frame";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, useFocusEffect, useNavigation } from "expo-router";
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
import { Action, Body, GroupScreen, LoadingStatus, MissingGroup, Screen, useStyles as useUIStyles } from "../components/ui";
import { useAuth } from "../auth/provider";
import { rememberGroup } from "../groups/active-group";
import { AdminHandoverNotice } from "../groups/admin-handover-notice";
import { useGroupChange } from "../groups/group-changes";
import { theme, themedStyles, useColors } from "../theme";
import { useLocale, useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { HowItWorks } from "../stats/how-it-works";
import { ON_SUN_MUTED, openPlayer, RankingRow, StatsHeading, useStyles as useSharedStyles } from "../stats/shared";
import { EloLink } from "./elo";
import { HallOfFameLink, MyAwardProgress, SeasonAwardsSection, SeasonPodiumCard, ShareSeasonButton } from "./season-awards";
import { SeasonChallengeProgress } from "./season-challenge-progress";
import { ShareSeasonImageButton } from "./season-card";
import { SeasonStatusChip, SeasonSteps } from "./season-selector";
import { StatsPanel, type SeasonSlots } from "./stats-panel";
import { useGroupSeason, type GroupSeasonData, type GroupStatsData } from "./use-group-season";

/**
 * `season`: the selected quarter («2026-Q1»), kept in the route's `temporada`
 * param so links and the Hall of Fame can open one; null for the current one.
 * `opened` changes each time the Hall of Fame opens a season, so Stats starts
 * over on Temporada instead of keeping the tab and filters it had.
 */
export function GroupSeasonScreen({ id, season, opened }: { id: string; season?: string | null; opened?: string }) {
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
  // Read again on the way back: a match opened from here can have new votes or events.
  const shown = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (shown.current) refresh();
      shown.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `refresh` is a new function every render; the load it runs is keyed by `id`.
    }, [id]),
  );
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
        <MissingGroup />
      </Screen>
    );
  if (state.status === "failed")
    return (
      <TabFrame tab="stats" id={id}>
        <Screen>
          <Body>{t("season.failed")}</Body>
          <Action label={common("retry")} onPress={retry} />
          {/* The Elo screen loads on its own and checks membership itself. */}
          <EloLink groupId={id} />
        </Screen>
      </TabFrame>
    );
  const { group } = state.data;
  return (
    <TabFrame tab="stats" id={id} name={group.name}>
    <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <AdminHandoverNotice key={id} groupId={id} aboveCover />
      <SeasonView
        key={opened}
        data={state.data}
        seasonKey={season ?? null}
        onSelectSeason={(key) => navigation.setParams({ temporada: key ?? "" })}
        refreshing={refreshing}
        onRefresh={refresh}
      />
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
  const played = getSeasonMatches(data.matches, { timeZone: season.timezone, season: key }).length;
  return {
    season,
    final,
    played,
    challenge: data.challenges.find((challenge) => challenge.season === key),
    // From the picker's options, as the web does: a closing quarter before the group's first match has no banner.
    closing: options.find((option) => option.season.status === "closing")?.season,
    standings,
    awards,
    notes: seasonAwardNotes(versions, Boolean(final), season.timezone, locale),
    recap: final ? seasonRecapLine(played, standings.length) : undefined,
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
    <StatsPanel
      data={data}
      userId={userId}
      season={selected?.season}
      options={options}
      onSelectSeason={select}
      notice={
        !data.seasons.seasonsEnabled ? (
          <Body muted>{copy("disabledNotice")}</Body>
        ) : (
          !history && <Body>{t("failed")}</Body>
        )
      }
    >
      {(slots) =>
        selected && <SeasonDetails data={data} view={selected} options={options} select={select} slots={slots} />
      }
    </StatsPanel>
  );
}

function SeasonDetails({ data, view, options, select, slots }: {
  data: GroupSeasonData;
  view: NonNullable<ReturnType<typeof seasonView>>;
  options: SeasonOption[];
  select: (id: string) => void;
  slots: SeasonSlots;
}) {
  const shared = useSharedStyles();
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.season");
  const copy = useTranslations("seasons");
  const awardsCopy = useTranslations("awards");
  const common = useTranslations("common");
  const locale = useLocale();
  const m = useMessage();
  const { season, final, played, challenge, closing, standings, awards, notes, recap, rows, players, ratings, movement, myPlayerId, mine, myHint } = view;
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
      <View style={[ui.card, styles.seasonBox]}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.seasonTitle}>
            {m(seasonName(season))}
          </Text>
          <SeasonSteps options={options} selectedId={season.id} onSelect={select} />
        </View>
        <SeasonStatusChip season={season} />
        <Text style={[styles.small, styles.muted]}>
          {t("dates", { start: formatLocalDay(season.startsOn, locale), end: formatLocalDay(season.endsOn, locale) })}
          {remaining != null && ` · ${t("daysLeft", { count: remaining })}`}
        </Text>
        {corrected && <Text style={[styles.small, styles.muted]}>{m(corrected)}</Text>}
        <View style={styles.pointsRow}>
          <Text style={styles.pointsText}>{copy("pointsShort")}</Text>
          <HowItWorks label={copy("pointsHelp")} />
        </View>
        <SeasonChallengeProgress challenge={challenge} played={played} style={styles.challenge} />
      </View>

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
          <Text style={[ui.body, shared.onSun]}>
            <Text style={styles.youInline}>{t("you")} </Text>
            {m(ordinal(mine.rank))} · {t("points", { points: mine.points })}
            {myHint && ` · ${m(nextPositionText(myHint, nameOf))}`}
          </Text>
          {myHint?.kind === "gap" && myHint.points <= 3 && (
            <Text style={[styles.small, shared.onSunMuted]}>{copy("oneWinGap")}</Text>
          )}
          {season.status !== "closed" && <MyAwardProgress standing={mine} style={shared.onSunMuted} />}
        </View>
      )}

      {slots.combosPreview}

      {standings.length === 0 ? (
        <EmptySeason players={data.players} />
      ) : (
        <View style={styles.list}>
          <StatsHeading>{m(standingsHeading(season.status, Boolean(final)))}</StatsHeading>
          {rows.map((row) => (
            <StandingRow
              key={row.standing.playerId}
              row={row}
              player={players.get(row.standing.playerId)}
              rating={ratings.get(row.standing.playerId)}
              movement={movement.get(row.standing.playerId)}
              isMe={row.standing.playerId === myPlayerId}
              highlighted={row.standing.playerId === slots.selectedPlayer}
              onPress={
                players.has(row.standing.playerId) ? () => openPlayer(data.group.id, row.standing.playerId) : undefined
              }
            />
          ))}
        </View>
      )}

      {standings.length > 0 && (season.status !== "closed" || final) && (
        <SeasonAwardsSection
          season={season}
          awards={awards}
          hasChallenge={Boolean(challenge)}
          nameOf={nameOf}
          today={getLocalDate(new Date(), season.timezone)}
          correctedNotes={notes.correctedNotes}
          correctedWeekNotes={notes.correctedWeekNotes}
          retroactiveNote={notes.retroactiveNote}
        />
      )}

      {slots.combos}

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
  highlighted,
  onPress,
}: {
  row: SeasonStandingRow;
  player: PlayerSummary | undefined;
  rating: PlayerRating | undefined;
  movement: number | null | undefined;
  isMe: boolean;
  /** The player chosen in the sentence. */
  highlighted: boolean;
  /** Opens the player's Elo card; absent for a deleted player. */
  onPress?: () => void;
}) {
  const styles = useStyles();
  const text = useSharedStyles();
  const colors = useColors();
  // Yellow, as the web's: the viewer's row and the chosen player's.
  const onSun = isMe || highlighted;
  const muted = onSun ? text.onSunMuted : text.muted;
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
    <RankingRow
      player={player}
      name={name}
      rank={standing.rank}
      medal={medal}
      highlighted={onSun}
      label={spoken}
      hint={t("elo.playerHint")}
      onPress={onPress}
      badges={
        <>
          {isMe && <Text style={styles.you}>{t("season.you")}</Text>}
          {moved && <Text style={[text.small, onSun ? text.onSun : moved.up ? text.up : text.muted]}>{moved.text}</Text>}
        </>
      }
      detail={<Text style={[text.small, muted]}>{m(standingRecordLine(standing, rating?.rating))}</Text>}
      figure={
        <Text style={[text.strong, onSun && text.onSun]}>
          {standing.points} <Text style={[text.small, muted]}>{t("season.pointsUnit")}</Text>
        </Text>
      }
      note={
        tiebreak && (
          <HowItWorks
            label={copy("tiebreakHelp")}
            text={copy("tiebreak")}
            color={onSun ? ON_SUN_MUTED : colors.muted}
          />
        )
      }
    />
  );
}

/** `low.data`: everyone at 0 pts, alphabetical, rank «—». */
function EmptySeason({ players }: { players: PlayerSummary[] }) {
  const styles = useStyles();
  const text = useSharedStyles();
  const t = useTranslations("native.season");
  const copy = useTranslations("seasons");
  const sorted = [...players].sort((a, b) => a.name.localeCompare(b.name, "es"));
  return (
    <View style={styles.list}>
      <View style={styles.note}>
        <Body>{copy("lowData")}</Body>
      </View>
      {sorted.map((player) => (
        <RankingRow
          key={player.id}
          player={player}
          name={player.name}
          rank="—"
          label={t("spokenUnranked", { name: player.name, pointsName: copy("pointsName") })}
          figure={
            <Text style={text.strong}>
              0 <Text style={[text.small, text.muted]}>{t("pointsUnit")}</Text>
            </Text>
          }
        />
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
  mine: { backgroundColor: colors.sun, borderColor: colors.ink, gap: 4 },
  seasonBox: { gap: 4, paddingTop: 8, paddingRight: 6, paddingBottom: 4, paddingLeft: 16 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm, minHeight: 44 },
  seasonTitle: { flexShrink: 1, color: colors.text, fontFamily: theme.font.heading, fontSize: 22, lineHeight: 28 },
  pointsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
  challenge: { paddingRight: 10, paddingBottom: 12 },
  pointsText: { flex: 1, color: colors.text, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 17 },
  pressed: { opacity: 0.75 },
  list: { gap: theme.space.sm },
  // «Tú» on the yellow row: ink with yellow text, readable in light and dark mode.
  you: {
    overflow: "hidden",
    borderRadius: 999,
    paddingHorizontal: 6,
    backgroundColor: colors.ink,
    color: colors.sun,
    fontFamily: theme.font.bold,
    fontSize: 11,
    lineHeight: 16,
    textTransform: "uppercase",
  },
  youInline: { fontFamily: theme.font.bold, textTransform: "uppercase" },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: colors.muted },
}));
