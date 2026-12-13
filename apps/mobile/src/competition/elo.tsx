import { PlayerAvatar } from "../players/player-avatar";
import { useMemo, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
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
import { Action, Body, Screen, TextLink, styles as ui } from "../components/ui";
import { theme } from "../theme";
import { useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { useGroupChange } from "../groups/group-changes";
import { PlayerAccount } from "../players/players";
import { ShareCardButton } from "../cards/share-card";
import { useGroupElo, type GroupEloData, type GroupLoadState } from "./use-group-season";

/** Loading, missing and failed states shared by the Elo screens; null when the data is ready. */
function NotReady({ state, retry }: { state: GroupLoadState<GroupEloData>; retry: () => void }) {
  const t = useTranslations("native");
  const common = useTranslations("common");
  if (state.status === "loading")
    return (
      <Screen>
        <Body>{t("elo.loading")}</Body>
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Body>{t("season.missingGroup")}</Body>
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{t("elo.failed")}</Body>
        <Action label={common("retry")} onPress={retry} />
      </Screen>
    );
  return null;
}

function ReadyScreen({
  stale,
  refreshing,
  refresh,
  children,
}: {
  stale: boolean;
  refreshing: boolean;
  refresh: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("native.season");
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
      {stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body muted>{t("stale")}</Body>
        </View>
      )}
      {children}
    </Screen>
  );
}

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
  const elo = useTranslations("elo");
  if (state.status !== "ready") return <NotReady state={state} retry={retry} />;
  const { data } = state;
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
    />
  );

  return (
    <ReadyScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <View style={styles.section}>
        <Text style={styles.small}>{elo("rankingIntro")}</Text>
        <EloHelp seasonsEnabled={data.seasons.seasonsEnabled} />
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
    </ReadyScreen>
  );
}

function EloRow({
  groupId,
  rating,
  rank,
  player,
  recent,
}: {
  groupId: string;
  rating: PlayerRating;
  rank: number | null;
  player: PlayerSummary;
  recent: { points: number[]; change: number } | undefined;
}) {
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={t("elo.playerHint")}
      onPress={() => router.push({ pathname: "/groups/[id]/players/[playerId]", params: { id: groupId, playerId: player.id } })}
      style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
    >
      <Text style={styles.rank}>{rank ?? "—"}</Text>
      <PlayerAvatar player={player} size={22} />
      <View style={styles.middle}>
        <Text style={styles.name} numberOfLines={2}>
          {player.name}
        </Text>
        <Text style={[styles.small, styles.muted]}>{detail}</Text>
      </View>
      {recent && (
        <View style={styles.spark}>
          <EloTrendLine points={recent.points} height={20} />
        </View>
      )}
      <View style={styles.value}>
        <Text style={styles.rating}>{shownElo(rating.rating)}</Text>
        {recent && <EloChange change={recent.change} />}
      </View>
    </Pressable>
  );
}

/** A player's «Nivel Elo» card (§4.11): rating, calibration, trend by period and the highest rating reached. */
export function PlayerEloScreen({ id, playerId }: { id: string; playerId: string }) {
  const { state, refreshing, refresh, retry } = useGroupElo(id);
  // Renamed in its edit form: read again, so back shows the new name.
  useGroupChange(id, refresh);
  const [period, setPeriod] = useState<EloTrendPeriod>("recent");
  const events = state.status === "ready" ? state.data.elo.events : undefined;
  const history = useMemo(() => playerRatingHistory(events ?? [], playerId), [events, playerId]);
  const t = useTranslations("native");
  const elo = useTranslations("elo");
  const m = useMessage();
  if (state.status !== "ready") return <NotReady state={state} retry={retry} />;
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
    <ReadyScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <Stack.Screen options={{ title: `${player.emoji} ${player.name}` }} />
      <PlayerAccount groupId={id} player={player} />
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
    </ReadyScreen>
  );
}

/** «Variación de Elo»: signed, with a spelled-out label for screen readers. */
function EloChange({ change }: { change: number }) {
  const m = useMessage();
  return (
    <Text
      accessibilityLabel={m(eloChangeLabel(change))}
      style={[styles.small, styles.tabular, change > 0 ? styles.up : styles.muted]}
    >
      {formatEloChange(change)}
    </Text>
  );
}

/**
 * Rating line from `points`, an SVG polyline as on web (`EloTrendLine` in apps/app).
 * Decorative: callers give the same trend as text, so screen readers skip it.
 */
export function EloTrendLine({ points, height }: { points: readonly number[]; height: number }) {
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
            stroke={theme.color.accent}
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
          <HelpSection title={t("titles.elo")} paragraphs={[elo("explainer"), elo("calibration"), elo("factorHelp"), elo("expected")]} />
          {seasonsEnabled && (
            <HelpSection title={t("elo.seasonPoints")} paragraphs={[elo("pointsExplainer"), elo("noPointsForMoments")]} />
          )}
          <HelpSection title={t("elo.whichNumber")} paragraphs={[elo("compare")]} />
        </View>
      )}
    </View>
  );
}

function HelpSection({ title, paragraphs }: { title: string; paragraphs: string[] }) {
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

const styles = StyleSheet.create({
  note: { backgroundColor: theme.color.surface, borderRadius: theme.radius, padding: theme.space.md },
  section: { gap: theme.space.xs },
  list: { gap: theme.space.sm },
  subheading: { paddingTop: theme.space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, padding: theme.space.sm + 4 },
  rank: {
    minWidth: 24,
    textAlign: "center",
    color: theme.color.muted,
    fontFamily: theme.font.heading,
    fontSize: 18,
    fontVariant: ["tabular-nums"],
  },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 16, fontWeight: "600" },
  spark: { width: 48 },
  value: { alignItems: "flex-end", minWidth: 44 },
  rating: {
    color: theme.color.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  card: { gap: theme.space.md - 4 },
  headline: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.space.md - 4, rowGap: theme.space.xs },
  big: { color: theme.color.text, fontFamily: theme.font.heading, fontSize: 44, lineHeight: 52, fontVariant: ["tabular-nums"] },
  badge: {
    overflow: "hidden",
    color: theme.color.text,
    backgroundColor: theme.color.background,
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
    borderRadius: theme.radius,
    backgroundColor: theme.color.background,
  },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: theme.radius - 4, paddingHorizontal: theme.space.xs },
  tabSelected: { backgroundColor: theme.color.surface, borderColor: theme.color.border, borderWidth: 1 },
  tabText: { color: theme.color.muted, fontFamily: theme.font.body, fontSize: 14, textAlign: "center" },
  tabTextSelected: { color: theme.color.text, fontWeight: "600" },
  trend: { gap: theme.space.sm },
  highest: { flexDirection: "row", justifyContent: "space-between", gap: theme.space.sm },
  help: { gap: theme.space.sm },
  helpBody: { gap: theme.space.md + 4 },
  helpSection: { gap: theme.space.sm },
  helpTitle: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 16, fontWeight: "600" },
  helpText: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  centered: { alignSelf: "center" },
  linkText: { color: theme.color.accent, fontFamily: theme.font.body, fontSize: 15, fontWeight: "600" },
  small: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: theme.color.muted },
  caps: { textTransform: "uppercase", letterSpacing: 1 },
  heading: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  up: { color: theme.color.accent },
});
