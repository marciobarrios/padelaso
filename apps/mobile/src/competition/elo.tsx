import { useMemo, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import type { PlayerSummary } from "@padelaso/data/queries";
import { playerRatingHistory, type PlayerRating } from "@padelaso/domain/elo";
import {
  ELO_COPY,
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
import { plural } from "@padelaso/domain/season-copy";
import { getSeasonKey } from "@padelaso/domain/seasons";
import { Action, Body, Screen, styles as ui } from "../components/ui";
import { theme } from "../theme";
import { es } from "../strings";
import { useGroupElo, type GroupEloData, type GroupLoadState } from "./use-group-season";

/** Loading, missing and failed states shared by the Elo screens; null when the data is ready. */
function NotReady({ state, retry }: { state: GroupLoadState<GroupEloData>; retry: () => void }) {
  if (state.status === "loading")
    return (
      <Screen>
        <Body>{es.loadingElo}</Body>
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Body>{es.missingGroup}</Body>
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{es.eloFailed}</Body>
        <Action label={es.retry} onPress={retry} />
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
          <Body muted>{es.seasonStale}</Body>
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
  const events = state.status === "ready" ? state.data.elo.events : undefined;
  const recent = useMemo(() => recentEloByPlayer(events ?? []), [events]);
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
        <Text style={styles.small}>{ELO_COPY.rankingIntro}</Text>
        <EloHelp seasonsEnabled={data.seasons.seasonsEnabled} />
      </View>
      {table.length === 0 ? (
        <View style={styles.note}>
          <Body>{ELO_COPY.noRatedMatches}</Body>
        </View>
      ) : (
        <View style={styles.list}>
          {established.map(({ rating, rank }) => row(rating, rank))}
          {calibrating.length > 0 && (
            <>
              <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.caps, styles.subheading]}>
                Nivel en calibración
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
  const detail = rating.provisional ? calibrationBadge(rating.matches) : plural(rating.matches, "partido", "partidos");
  const spoken = [
    rank === null ? null : `Puesto ${rank}`,
    player.name,
    detail,
    `${es.elo} ${shownElo(rating.rating)}`,
    recent && `${eloChangeLabel(recent.change)} en el último partido`,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Abre su nivel Elo"
      onPress={() => router.push({ pathname: "/groups/[id]/players/[playerId]", params: { id: groupId, playerId: player.id } })}
      style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
    >
      <Text style={styles.rank}>{rank ?? "—"}</Text>
      <Text style={styles.emoji}>{player.emoji}</Text>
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
  const [period, setPeriod] = useState<EloTrendPeriod>("recent");
  const events = state.status === "ready" ? state.data.elo.events : undefined;
  const history = useMemo(() => playerRatingHistory(events ?? [], playerId), [events, playerId]);
  if (state.status !== "ready") return <NotReady state={state} retry={retry} />;
  const { data } = state;
  const player = data.players.find((candidate) => candidate.id === playerId);
  if (!player)
    return (
      <Screen>
        <Stack.Screen options={{ title: es.player }} />
        <Body>{es.missingPlayer}</Body>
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
      <View style={[ui.card, styles.card]}>
        {/* Sentence case: the copy says «Elo», never «ELO». */}
        <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.heading]}>
          {es.elo}
        </Text>
        {!rating ? (
          <Body muted>{ELO_COPY.noPlayerRating}</Body>
        ) : (
          <>
            <View
              accessible
              accessibilityLabel={`${es.elo} ${shownElo(rating.rating)}${rating.provisional ? `. ${calibrationBadge(rating.matches)}` : ""}`}
              style={styles.headline}
            >
              <Text style={styles.big}>{shownElo(rating.rating)}</Text>
              {rating.provisional && <Text style={styles.badge}>{calibrationBadge(rating.matches)}</Text>}
            </View>
            {rating.provisional && <Text style={[styles.small, styles.muted]}>{ELO_COPY.calibration}</Text>}

            <View accessibilityRole="tablist" accessibilityLabel="Periodo de la tendencia" style={styles.tabs}>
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
                    <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {trend ? (
              <View style={styles.trend}>
                <EloTrendLine points={trend.points} height={72} />
                <Text style={[styles.small, styles.muted]}>{trend.summary(player.name)}</Text>
              </View>
            ) : (
              <Text style={[styles.small, styles.muted]}>{ELO_COPY.noSeasonMatches}</Text>
            )}

            {highest !== null && (
              <View accessible accessibilityLabel={`${ELO_COPY.highest}: ${shownElo(highest)}`} style={styles.highest}>
                <Text style={[ui.body, styles.muted]}>{ELO_COPY.highest}</Text>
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
  return (
    <Text
      accessibilityLabel={eloChangeLabel(change)}
      style={[styles.small, styles.tabular, change > 0 ? styles.up : styles.muted]}
    >
      {formatEloChange(change)}
    </Text>
  );
}

/**
 * Rating line from `points`, drawn with rotated Views (the app has no SVG).
 * Decorative: callers give the same trend as text, so screen readers skip it.
 */
export function EloTrendLine({ points, height }: { points: readonly number[]; height: number }) {
  const [width, setWidth] = useState(0);
  const stroke = 2;
  const coords = eloTrendCoords(points, width, height, stroke + 1);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ height, width: "100%" }}
    >
      {width > 0 &&
        coords.slice(1).map((end, i) => {
          const start = coords[i];
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          // Each segment overlaps the next by its stroke so the joins have no gaps.
          const length = Math.hypot(dx, dy) + stroke;
          return (
            <View
              key={i}
              style={{
                position: "absolute",
                left: (start.x + end.x) / 2 - length / 2,
                top: (start.y + end.y) / 2 - stroke / 2,
                width: length,
                height: stroke,
                borderRadius: stroke / 2,
                backgroundColor: theme.color.accent,
                transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
              }}
            />
          );
        })}
    </View>
  );
}

/** «¿Cómo funciona?»: Nivel Elo, season points and which number to read, as the web's ⓘ drawer. */
export function EloHelp({ seasonsEnabled }: { seasonsEnabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.help}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${ELO_COPY.helpTitle} ${seasonsEnabled ? "Nivel Elo y puntos de temporada" : "Nivel Elo"}`}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.link, pressed && ui.pressed]}
      >
        <Text style={styles.linkText}>
          ⓘ {ELO_COPY.helpTitle} {open ? "▴" : "▾"}
        </Text>
      </Pressable>
      {open && (
        <View style={[ui.card, styles.helpBody]}>
          <HelpSection title={es.elo} paragraphs={[ELO_COPY.explainer, ELO_COPY.calibration, ELO_COPY.factorHelp, ELO_COPY.expected]} />
          {seasonsEnabled && (
            <HelpSection title="Puntos de temporada" paragraphs={[ELO_COPY.pointsExplainer, ELO_COPY.noPointsForMoments]} />
          )}
          <HelpSection title="¿Qué número miro?" paragraphs={[ELO_COPY.compare]} />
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
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint="Ranking de todo el historial; no se reinicia"
      onPress={() => router.push({ pathname: "/groups/[id]/elo", params: { id: groupId } })}
      style={({ pressed }) => [styles.link, styles.centered, pressed && ui.pressed]}
    >
      <Text style={styles.linkText}>{es.openElo}</Text>
    </Pressable>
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
  emoji: { fontSize: 22 },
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
