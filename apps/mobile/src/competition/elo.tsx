import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { Stack, router } from "expo-router";
import Svg, { Polyline } from "react-native-svg";
import type { PlayerSummary } from "@padelaso/data/queries";
import { playerRatingHistory, type PlayerRating } from "@padelaso/domain/elo";
import {
  calibrationBadge,
  eloChangeLabel,
  eloLeaderboard,
  eloTrendCoords,
  eloTrendPeriods,
  formatEloChange,
  getEloTrend,
  highestElo,
  recentEloByPlayer,
  shownElo,
  type EloTrendPeriod,
} from "@padelaso/domain/elo-display";
import { getSeasonKey } from "@padelaso/domain/seasons";
import { Action, Body, GroupNotReady, GroupScreen, LoadingStatus, Screen, TextLink, useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { useGroupChange } from "../groups/group-changes";
import { PlayerAccount } from "../players/players";
import { PlayerRivalries } from "../players/player-rivalries";
import { ShareCardButton } from "../cards/share-card";
import { openPlayer, RankingRow, StatsHeading, useStyles as useSharedStyles } from "../stats/shared";
import { useGroupElo, usePlayerMatches, type GroupEloData, type GroupStatsData } from "./use-group-season";

/**
 * «Nivel Elo» (plans/seasons-elo-ux.md §4.10), as on web Stats → General: the
 * whole history, players who finished calibration ranked, then those still in
 * «Nivel en calibración». Each row opens the player's Elo card.
 */
export function EloRankingScreen({ id }: { id: string }) {
  const { state, refreshing, refresh, retry } = useGroupElo(id);
  // A player renamed from its card: read again, so back shows the new name.
  useGroupChange(id, refresh);
  const events = state.status === "ready" ? state.data.elo.events : undefined;
  const recent = useMemo(() => recentEloByPlayer(events ?? []), [events]);
  const t = useTranslations("native.elo");
  if (state.status !== "ready")
    return <GroupNotReady state={state} retry={retry} loading={t("loading")} failed={t("failed")} />;
  return (
    <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <EloTable data={state.data} recent={recent} />
    </GroupScreen>
  );
}

/** Stats › Ranking › «Nivel Elo»: the same table, loaded when that part is picked and again each time Stats reads its `data`. */
export function EloSection({ data, selectedPlayer }: { data: GroupStatsData; selectedPlayer: string | null }) {
  const groupId = data.group.id;
  const { state, retry, refresh } = useGroupElo(groupId);
  const read = useRef(data);
  useEffect(() => {
    if (read.current === data) return;
    read.current = data;
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `refresh` is a new function every render; only new data starts a read.
  }, [data]);
  useGroupChange(groupId, refresh);
  const events = state.status === "ready" ? state.data.elo.events : undefined;
  const recent = useMemo(() => recentEloByPlayer(events ?? []), [events]);
  const t = useTranslations("native.elo");
  const common = useTranslations("common");
  if (state.status === "loading") return <LoadingStatus label={t("loading")} />;
  if (state.status !== "ready")
    return (
      <>
        <Body>{t("failed")}</Body>
        <Action outline label={common("retry")} onPress={retry} />
      </>
    );
  return <EloTable data={state.data} recent={recent} titled selectedPlayer={selectedPlayer} />;
}

function EloTable({
  data,
  recent,
  titled = false,
  selectedPlayer = null,
}: {
  data: GroupEloData;
  recent: Map<string, { points: number[]; change: number }>;
  /** With its own title, for Stats; the Elo screen has it in its header. */
  titled?: boolean;
  /** The player filter only highlights their row: the table is always the whole history. */
  selectedPlayer?: string | null;
}) {
  const styles = useStyles();
  const shared = useSharedStyles();
  const t = useTranslations("native.elo");
  const elo = useTranslations("elo");
  const players = new Map(data.players.map((player) => [player.id, player]));
  const table = eloLeaderboard(data.elo.ratings, (playerId) => players.has(playerId));
  const established = table.filter(({ rank }) => rank !== null);
  const calibrating = table.filter(({ rank }) => rank === null);
  const row = (rating: PlayerRating, rank: number | null) => (
    <EloRow
      key={rating.playerId}
      groupId={data.group.id}
      rating={rating}
      rank={rank}
      player={players.get(rating.playerId)!}
      recent={recent.get(rating.playerId)}
      highlighted={rating.playerId === selectedPlayer}
    />
  );

  return (
    <>
      <View>
        <View style={styles.titleRow}>
          {titled ? <StatsHeading>{elo("title")}</StatsHeading> : <Text style={[shared.intro, styles.grow]}>{elo("rankingIntro")}</Text>}
          <EloHelpButton seasonsEnabled={data.seasons.seasonsEnabled} />
        </View>
        {titled && <Text style={shared.intro}>{elo("rankingIntro")}</Text>}
      </View>
      {table.length === 0 ? (
        <View style={styles.note}>
          <Body>{elo("noRatedMatches")}</Body>
        </View>
      ) : (
        <View style={styles.list}>
          {established.map(({ rating, rank }) => row(rating, rank))}
          {calibrating.length > 0 && (
            <>
              <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.caps, styles.subheading]}>
                {t("calibrating")}
              </Text>
              {calibrating.map(({ rating }) => row(rating, null))}
            </>
          )}
        </View>
      )}
    </>
  );
}

function EloRow({
  groupId,
  rating,
  rank,
  player,
  recent,
  highlighted,
}: {
  groupId: string;
  rating: PlayerRating;
  rank: number | null;
  player: PlayerSummary;
  recent: { points: number[]; change: number } | undefined;
  highlighted: boolean;
}) {
  const styles = useStyles();
  const shared = useSharedStyles();
  const colors = useColors();
  const t = useTranslations("native");
  const m = useMessage();
  const detail = rating.provisional ? m(calibrationBadge(rating.matches)) : t("elo.matches", { count: rating.matches });
  const spoken = [
    rank === null ? null : t("season.spokenRank", { rank }),
    player.name,
    detail,
    t("elo.rating", { rating: shownElo(rating.rating) }),
    recent && t("elo.lastMatch", { change: m(eloChangeLabel(recent.change)) }),
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <RankingRow
      player={player}
      name={player.name}
      rank={rank ?? "—"}
      highlighted={highlighted}
      label={spoken}
      hint={t("elo.playerHint")}
      onPress={() => openPlayer(groupId, player.id)}
      detail={<Text style={[shared.small, highlighted ? shared.onSunMuted : shared.muted]}>{detail}</Text>}
      figure={
        <View style={styles.figure}>
          {recent && (
            <View style={styles.spark}>
              <EloTrendLine points={recent.points} height={20} color={highlighted ? colors.ink : undefined} />
            </View>
          )}
          <View style={styles.value}>
            <Text style={[shared.strong, highlighted && shared.onSun]}>{shownElo(rating.rating)}</Text>
            {recent && <EloChange change={recent.change} style={highlighted && shared.onSun} />}
          </View>
        </View>
      }
    />
  );
}

/** A player's «Nivel Elo» card (§4.11): rating, calibration, trend by period and the highest rating reached. */
export function PlayerEloScreen({ id, playerId }: { id: string; playerId: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const eloLoad = useGroupElo(id);
  const matchesLoad = usePlayerMatches(id, playerId);
  const { state } = eloLoad;
  const refreshing = eloLoad.refreshing || matchesLoad.refreshing;
  const refresh = () => {
    eloLoad.refresh();
    matchesLoad.refresh();
  };
  const retry = () => {
    eloLoad.retry();
    matchesLoad.retry();
  };
  // Renamed in its edit form: read again, so back shows the new name.
  useGroupChange(id, refresh);
  const [period, setPeriod] = useState<EloTrendPeriod>("recent");
  const events = state.status === "ready" ? state.data.elo.events : undefined;
  const history = useMemo(() => playerRatingHistory(events ?? [], playerId), [events, playerId]);
  const t = useTranslations("native");
  const elo = useTranslations("elo");
  const m = useMessage();
  if (state.status !== "ready")
    return <GroupNotReady state={state} retry={retry} loading={t("elo.loading")} failed={t("elo.failed")} />;
  const { data } = state;
  const player = data.players.find((candidate) => candidate.id === playerId);
  if (!player)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("titles.player") }} />
        <Body>{t("elo.missingPlayer")}</Body>
      </Screen>
    );
  const rating = data.elo.ratings.find((candidate) => candidate.playerId === playerId);
  const { seasonsEnabled, timezone } = data.seasons;
  const periods = eloTrendPeriods({ seasonsEnabled, season: getSeasonKey(new Date(), timezone), timeZone: timezone });
  // A period that went away (seasons turned off on refresh) falls back to the first one.
  const selectedPeriod = periods.find(({ value }) => value === period) ?? periods[0];
  const range = selectedPeriod.window;
  const trend = getEloTrend(history, range);
  const highest = highestElo(history);

  return (
    <GroupScreen stale={state.stale || (matchesLoad.state.status === "ready" && matchesLoad.state.stale)} refreshing={refreshing} refresh={refresh}>
      <Stack.Screen options={{ title: player.name }} />
      <View style={styles.court}>
        <View style={styles.baseline} />
        <View style={styles.net} />
        <Text style={styles.portrait}>{player.emoji}</Text>
      </View>
      <PlayerAccount group={data.group} player={player} />
      <ShareCardButton
        card="player"
        groupId={id}
        params={{ player: player.id }}
        link={{ kind: "player", groupId: id, playerId: player.id }}
      />
      <View style={[ui.card, styles.card]}>
        {/* Sentence case: the copy says «Elo», never «ELO». */}
        <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.heading]}>
          {t("titles.elo")}
        </Text>
        {!rating ? (
          <Body muted>{elo("noPlayerRating")}</Body>
        ) : (
          <>
            <View
              accessible
              accessibilityLabel={`${t("elo.rating", { rating: shownElo(rating.rating) })}${rating.provisional ? `. ${m(calibrationBadge(rating.matches))}` : ""}`}
              style={styles.headline}
            >
              <Text style={styles.big}>{shownElo(rating.rating)}</Text>
              {rating.provisional && <Text style={styles.badge}>{m(calibrationBadge(rating.matches))}</Text>}
            </View>
            {rating.provisional && <Text style={[styles.small, styles.muted]}>{elo("calibration")}</Text>}

            <View accessibilityRole="tablist" accessibilityLabel={t("elo.trendPeriod")} style={styles.tabs}>
              {periods.map(({ value, label }) => {
                const selected = value === selectedPeriod.value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => setPeriod(value)}
                    style={({ pressed }) => [styles.tab, selected && styles.tabSelected, pressed && ui.pressed]}
                  >
                    <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{m(label)}</Text>
                  </Pressable>
                );
              })}
            </View>
            {trend ? (
              <View style={styles.trend}>
                <EloTrendLine points={trend.points} height={72} />
                <Text style={[styles.small, styles.muted]}>{m(trend.summary(player.name))}</Text>
              </View>
            ) : (
              <Text style={[styles.small, styles.muted]}>{elo("noSeasonMatches")}</Text>
            )}

            {highest !== null && (
              <View accessible accessibilityLabel={`${elo("highest")}: ${shownElo(highest)}`} style={styles.highest}>
                <Text style={[ui.body, styles.muted]}>{elo("highest")}</Text>
                <Text style={[ui.body, styles.tabular]}>{shownElo(highest)}</Text>
              </View>
            )}
          </>
        )}
      </View>
      <EloHelp seasonsEnabled={seasonsEnabled} />
      {/* Shown once the player's matches are read; a failed first read says so, a failed refresh keeps the last ones. */}
      {matchesLoad.state.status !== "loading" && (
        <PlayerRivalries
          groupId={id}
          player={player}
          players={data.players}
          matches={matchesLoad.state.status === "ready" ? matchesLoad.state.data.matches : null}
        />
      )}
    </GroupScreen>
  );
}

/** «Variación de Elo»: signed, with a spelled-out label for screen readers. */
function EloChange({ change, style }: { change: number; style?: StyleProp<TextStyle> }) {
  const styles = useStyles();
  const m = useMessage();
  return (
    <Text
      accessibilityLabel={m(eloChangeLabel(change))}
      style={[styles.small, styles.tabular, change > 0 ? styles.up : styles.muted, style]}
    >
      {formatEloChange(change)}
    </Text>
  );
}

/**
 * Rating line from `points`, an SVG polyline as on web (`EloTrendLine` in apps/app).
 * Decorative: callers give the same trend as text, so screen readers skip it.
 */
export function EloTrendLine({ points, height, color }: { points: readonly number[]; height: number; color?: string }) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const stroke = 2;
  // Drawn at the measured width in real points, so the stroke keeps its width (the web scales a viewBox instead).
  const coords = eloTrendCoords(points, width, height, stroke + 1);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ height, width: "100%" }}
    >
      {width > 0 && coords.length > 1 && (
        <Svg width={width} height={height}>
          <Polyline
            points={coords.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ")}
            fill="none"
            stroke={color ?? colors.accent}
            strokeWidth={stroke}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </Svg>
      )}
    </View>
  );
}

/** «¿Cómo funciona?»: Nivel Elo, season points and which number to read, as the web's ⓘ drawer. */
export function EloHelp({ seasonsEnabled }: { seasonsEnabled: boolean }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const [open, setOpen] = useState(false);
  const t = useTranslations("native");
  const elo = useTranslations("elo");
  return (
    <View style={styles.help}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${elo("helpTitle")} ${t(seasonsEnabled ? "elo.helpTopicsWithSeasons" : "elo.helpTopics")}`}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.link, pressed && ui.pressed]}
      >
        <Text style={styles.linkText}>
          ⓘ {elo("helpTitle")} {open ? "▴" : "▾"}
        </Text>
      </Pressable>
      {open && (
        <View style={[ui.card, styles.helpBody]}>
          <EloHelpSections seasonsEnabled={seasonsEnabled} />
        </View>
      )}
    </View>
  );
}

/** The same help behind an ⓘ beside a heading, in a sheet, as the web's match page. */
export function EloHelpButton({ seasonsEnabled }: { seasonsEnabled: boolean }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const elo = useTranslations("elo");
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={elo("help.open")}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.helpIcon, pressed && ui.pressed]}
      >
        <Icon name="info" color={colors.text} size={18} />
      </Pressable>
      <Sheet visible={open} title={elo("helpTitle")} onClose={() => setOpen(false)}>
        <View style={styles.helpSheet}>
          <EloHelpSections seasonsEnabled={seasonsEnabled} />
        </View>
      </Sheet>
    </>
  );
}

function EloHelpSections({ seasonsEnabled }: { seasonsEnabled: boolean }) {
  const t = useTranslations("native");
  const elo = useTranslations("elo");
  return (
    <>
      <HelpSection title={t("titles.elo")} paragraphs={[elo("explainer"), elo("calibration"), elo("factorHelp"), elo("expected")]} />
      {seasonsEnabled && (
        <HelpSection title={t("elo.seasonPoints")} paragraphs={[elo("pointsExplainer"), elo("noPointsForMoments")]} />
      )}
      <HelpSection title={t("elo.whichNumber")} paragraphs={[elo("compare")]} />
    </>
  );
}

function HelpSection({ title, paragraphs }: { title: string; paragraphs: string[] }) {
  const styles = useStyles();
  return (
    <View style={styles.helpSection}>
      <Text accessibilityRole="header" style={styles.helpTitle}>
        {title}
      </Text>
      {paragraphs.map((text) => (
        <Text key={text} style={[styles.helpText, styles.muted]}>
          {text}
        </Text>
      ))}
    </View>
  );
}

/** The group screen's way in to «Nivel Elo», shown with seasons on or off. */
export function EloLink({ groupId }: { groupId: string }) {
  const t = useTranslations("native.elo");
  return (
    <TextLink
      label={t("open")}
      hint={t("openHint")}
      onPress={() => router.push({ pathname: "/groups/[id]/elo", params: { id: groupId } })}
    />
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  note: { backgroundColor: colors.surface, borderRadius: theme.radius, padding: theme.space.md },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
  grow: { flex: 1 },
  list: { gap: theme.space.sm },
  court: { backgroundColor: colors.court, borderColor: colors.line, borderWidth: 3, borderRadius: 20, minHeight: 154, alignItems: "center", justifyContent: "center", boxShadow: colors.shadow, transform: [{ rotate: "-1deg" }] },
  baseline: { position: "absolute", inset: 14, borderColor: "#ffffff99", borderWidth: 2 },
  net: { position: "absolute", left: 14, right: 14, height: 2, backgroundColor: "#ffffff99" },
  portrait: { fontSize: 54, padding: 14, backgroundColor: colors.sun, borderRadius: 60, overflow: "hidden", borderColor: colors.ink, borderWidth: 2 },
  subheading: { paddingTop: theme.space.sm },
  figure: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  spark: { width: 48 },
  value: { alignItems: "flex-end", minWidth: 44 },
  card: { gap: theme.space.md - 4 },
  headline: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.space.md - 4, rowGap: theme.space.xs },
  big: { color: colors.text, fontFamily: theme.font.heading, fontSize: 44, lineHeight: 52, fontVariant: ["tabular-nums"] },
  badge: {
    overflow: "hidden",
    color: colors.text,
    backgroundColor: colors.background,
    borderRadius: 999,
    paddingHorizontal: theme.space.sm + 2,
    paddingVertical: 3,
    fontFamily: theme.font.body,
    fontSize: 13,
  },
  tabs: {
    flexDirection: "row",
    gap: theme.space.xs,
    padding: theme.space.xs,
    borderRadius: 999,
    borderWidth: 3,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 999, paddingHorizontal: theme.space.xs },
  tabSelected: { backgroundColor: colors.text },
  tabText: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, textAlign: "center" },
  tabTextSelected: { color: colors.background, fontFamily: theme.font.bold },
  trend: { gap: theme.space.sm },
  highest: { flexDirection: "row", justifyContent: "space-between", gap: theme.space.sm },
  help: { gap: theme.space.sm },
  helpBody: { gap: theme.space.md + 4 },
  helpSheet: { gap: theme.space.md + 4 },
  helpIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  helpSection: { gap: theme.space.sm },
  helpTitle: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20 },
  helpText: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  centered: { alignSelf: "center" },
  linkText: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 15 },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: colors.muted },
  caps: { textTransform: "uppercase", letterSpacing: 1 },
  heading: { fontFamily: theme.font.bold },
  tabular: { fontVariant: ["tabular-nums"] },
  up: { color: colors.accent },
}));
