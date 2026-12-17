import { Ball } from "../components/ball";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { getMatchTeamSlots, getSetWins, type MatchTeamSlot, type TeamSlotPlayer } from "@padelaso/domain/matches";
import type { Match } from "@padelaso/domain/types";
import type { MatchCombo } from "@padelaso/domain/stats";
import { useMessage } from "../i18n/message";
import { Action, Body, LoadingStatus, GroupScreen, Screen, TextLink, useStyles as useUIStyles } from "../components/ui";
import { useGroupMatches } from "../competition/use-group-season";
import { useGroupChange } from "../groups/group-changes";
import { useDeletingMatches } from "./unsaved-matches";
import { useTeamName } from "../i18n/team";
import { theme, themedStyles } from "../theme";

type Players = ReadonlyMap<string, TeamSlotPlayer>;

/** A match's day, «jueves, 3 de diciembre», as the web's match cards show it. */
const MATCH_DAY = { weekday: "long", day: "numeric", month: "long" } as const;

/** A team's names, «Ana y Luis», with «Jugador eliminado» for a deleted player. */
function useTeamLabel() {
  const teamName = useTeamName();
  const common = useTranslations("common");
  return (slots: MatchTeamSlot<TeamSlotPlayer>[]) =>
    teamName(slots.map(({ player }) => player?.name ?? common("deletedPlayer")));
}

/** Who won on sets, or null for a draw or a match without a score. */
export function winnerOf(match: Match): 1 | 2 | null {
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  return team1Wins === team2Wins ? null : team1Wins > team2Wins ? 1 : 2;
}

/**
 * Both teams with their avatars and names, each followed by its games in
 * every set, like a padel scoreboard. The winning team shows in the accent colour,
 * unless `stale` says the score may be missing a set.
 */
export function MatchScoreboard({
  match,
  players,
  stale = false,
  spoken = true,
  detail = false,
}: {
  match: Match;
  players: Players;
  stale?: boolean;
  /** False inside a list row whose own label already says the score, so TalkBack doesn't stop on it twice. */
  spoken?: boolean;
  /** The match screen's board: column captions, a rule between teams and bigger games, as Cape. */
  detail?: boolean;
}) {
  const styles = useStyles();
  const matchesT = useTranslations("matches");
  const teamLabel = useTeamLabel();
  const score = useScoreSummary();
  const winner = stale ? null : winnerOf(match);
  const teams = [
    { team: 1 as const, slots: getMatchTeamSlots(match.team1, players) },
    { team: 2 as const, slots: getMatchTeamSlots(match.team2, players) },
  ];
  // As on the web: with one set the avatars sit beside the names; with two or three, only
  // when both names fit on one line there; with more they stack above, leaving the games room.
  const [widths, setWidths] = useState<{ cell: number; avatars: number[]; names: number[] }>({ cell: 0, avatars: [], names: [] });
  const measure = (part: "avatars" | "names", index: number, width: number) =>
    setWidths((current) => {
      if (current[part][index] === width) return current;
      const next = [...current[part]];
      next[index] = width;
      return { ...current, [part]: next };
    });
  const fits =
    widths.cell > 0 &&
    [0, 1].every((i) => widths.avatars[i] !== undefined && widths.names[i] !== undefined && widths.avatars[i] + theme.space.sm + widths.names[i] <= widths.cell - 1);
  const beside = match.sets.length <= 1 || (match.sets.length <= 3 && fits);
  return (
    <View
      style={styles.board}
      {...(spoken
        ? { accessible: true, accessibilityLabel: score(match, players) }
        : { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" as const })}
    >
      {detail && (
        <View style={styles.captions} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.caption}>{matchesT("card.teams").toUpperCase()}</Text>
          <View style={styles.games}>
            {match.sets.map((_, index) => (
              <Text key={index} style={[styles.caption, styles.captionSet]}>
                {(match.sets.length > 1 ? String(index + 1) : matchesT("set", { number: index + 1 })).toUpperCase()}
              </Text>
            ))}
          </View>
        </View>
      )}
      {teams.map(({ team, slots }, index) => (
        <View key={team} style={[styles.team, detail && styles.detailTeam, detail && index > 0 && styles.rule]}>
          {/* Avatars above the names, so five sets still leave the names room on a narrow phone. */}
          <View
            style={[styles.players, beside && styles.beside]}
            onLayout={index === 0 ? (event) => {
              const cell = event.nativeEvent.layout.width;
              setWidths((current) => (current.cell === cell ? current : { ...current, cell }));
            } : undefined}
          >
            <Text
              style={[styles.avatars, !beside && styles.stacked]}
              maxFontSizeMultiplier={1.5}
              onLayout={(event) => measure("avatars", index, event.nativeEvent.layout.width)}
            >
              {slots.map(({ player }) => player?.emoji ?? "👤").join("")}
            </Text>
            <Text style={[styles.name, beside && styles.besideName, winner === team && styles.won]}>{teamLabel(slots)}</Text>
            {/* The name's width on one line, unseen, to decide where the avatars go. */}
            <Text
              style={[styles.name, styles.measure]}
              numberOfLines={1}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              onLayout={(event) => measure("names", index, event.nativeEvent.layout.width)}
            >
              {teamLabel(slots)}
            </Text>
          </View>
          <View style={styles.games}>
            {match.sets.map((set, index) => {
              const games = team === 1 ? set.team1Score : set.team2Score;
              const other = team === 1 ? set.team2Score : set.team1Score;
              return (
                <Text
                  key={index}
                  style={[styles.game, detail && match.sets.length <= 3 && styles.detailGame, games > other && styles.setWon]}
                  maxFontSizeMultiplier={1.5}
                >
                  {games}
                </Text>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

/** «🏆 Ganan Ana y Luis» under the score, as Cape's board; nothing for a draw. */
export function MatchWinner({ match, players }: { match: Match; players: Players }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.matches");
  const matchesT = useTranslations("matches");
  const teamLabel = useTeamLabel();
  const winner = winnerOf(match);
  if (!winner) return null;
  const team = teamLabel(getMatchTeamSlots(winner === 1 ? match.team1 : match.team2, players));
  return (
    <View style={styles.winner} accessible accessibilityLabel={t("winner", { team })}>
      <Text style={ui.body}>🏆</Text>
      <Text style={styles.chip}>{matchesT("card.winners")}</Text>
      <Text style={[ui.body, styles.winnerName]}>{team}</Text>
    </View>
  );
}

/** What a screen reader says for a score: the teams, then every set. */
function useScoreSummary() {
  const t = useTranslations("native.match");
  const teamLabel = useTeamLabel();
  return (match: Match, players: Players) =>
    [
      t("teams", {
        team1: teamLabel(getMatchTeamSlots(match.team1, players)),
        team2: teamLabel(getMatchTeamSlots(match.team2, players)),
      }),
      ...match.sets.map((set, index) =>
        t("set", { number: index + 1, team1: set.team1Score, team2: set.team2Score }),
      ),
    ].join(". ");
}

/** What a screen reader says for a match row: its day, court, teams and every set. */
function useMatchSummary() {
  const t = useTranslations("native.match");
  const format = useFormatter();
  const score = useScoreSummary();
  return (match: Match, players: Players) =>
    [
      format.dateTime(new Date(match.date), MATCH_DAY),
      match.courtNumber ? t("court", { number: match.courtNumber }) : null,
      score(match, players),
    ]
      .filter(Boolean)
      .join(". ");
}

/**
 * A group's matches, newest recorded first, as on the web's Partidos tab
 * (MAR-449). Each one opens its detail.
 */
export function MatchesScreen({ id }: { id: string }) {
  const styles = useStyles();
  const { state, refreshing, refresh, retry } = useGroupMatches(id);
  // A player renamed or the group changed elsewhere in the app: read again.
  useGroupChange(id, refresh);
  // A match recorded, corrected or deleted on another device meanwhile (MAR-452): read again on return.
  const latestRefresh = useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") latestRefresh.current();
    });
    return () => subscription.remove();
  }, []);
  const t = useTranslations("native");
  const matches = useTranslations("matches");
  const common = useTranslations("common");
  if (state.status === "loading")
    return (
      <Screen>
        <LoadingStatus label={t("matches.loading")} />
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Body>{t("season.missingGroup")}</Body>
        <Action label={t("app.backToAccount")} onPress={() => router.replace("/")} />
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{t("matches.failed")}</Body>
        <Action label={common("retry")} onPress={retry} />
      </Screen>
    );
  const { data } = state;
  const players: Players = new Map(data.players.map((player) => [player.id, player]));
  return (
    <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <Action
        label={matches("newMatch")}
        onPress={() => router.push({ pathname: "/groups/[id]/matches/new", params: { id } })}
      />
      {data.matches.length === 0 ? (
        <><Ball /><Body muted>{matches("list.empty")}</Body></>
      ) : (
        <View style={styles.list}>
          {data.matches.map((match) => (
            <MatchRow key={match.id} groupId={id} match={match} players={players} combos={data.combos.get(match.id)} />
          ))}
        </View>
      )}
    </GroupScreen>
  );
}

/** One match in a list: its day, court and scoreboard. Opens its detail. */
export function MatchRow({
  groupId,
  match,
  players,
  combos,
}: {
  groupId: string;
  match: Match;
  players: Players;
  /** The match's combos, shown as their emojis under the score. */
  combos?: readonly MatchCombo[];
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native");
  const summary = useMatchSummary();
  // Deleted on this phone: gone from every list at once, before the list is read again.
  const deleting = useDeletingMatches();
  if (deleting.has(match.id)) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={summary(match, players)}
      accessibilityHint={t("matches.rowHint")}
      onPress={() => router.push({ pathname: "/matches/[id]", params: { id: match.id, group: groupId } })}
      style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
    >
      <MatchCardContent match={match} players={players} />
      {combos && combos.length > 0 && <ComboEmojis combos={combos} />}
    </Pressable>
  );
}

/** A list card's combos, as their emojis: the fun matches stand out before they're opened (as on the web). */
function ComboEmojis({ combos }: { combos: readonly MatchCombo[] }) {
  const styles = useStyles();
  const t = useTranslations("matches.combos");
  const m = useMessage();
  return (
    <View
      accessible
      accessibilityLabel={`${t("cardLabel", { count: combos.length })}: ${combos.map((combo) => m(combo.award.title)).join(", ")}`}
      style={styles.combos}
    >
      <Text style={styles.comboCount}>{t("cardLabel", { count: combos.length })}</Text>
      <Text style={styles.comboEmojis} numberOfLines={1}>
        {combos.map((combo) => combo.award.emoji).join(" ")}
      </Text>
    </View>
  );
}

/** A list card's day, court and scoreboard: also the new match's summary before it's saved. */
export function MatchCardContent({ match, players }: { match: Match; players: Players }) {
  const styles = useStyles();
  const t = useTranslations("native");
  const format = useFormatter();
  return (
    <>
      <View style={styles.meta}>
        <Text style={styles.detail}>{format.dateTime(new Date(match.date), MATCH_DAY)}</Text>
        {match.courtNumber ? (
          <Text style={styles.detail}>{t("match.court", { number: match.courtNumber })}</Text>
        ) : null}
      </View>
      <MatchScoreboard match={match} players={players} spoken={false} />
      {match.finishedAt === null && <Text style={styles.detail}>{t("match.live")}</Text>}
    </>
  );
}

/** The group screen's way in to its matches. */
export function MatchesLink({ groupId }: { groupId: string }) {
  const t = useTranslations("native.matches");
  return (
    <TextLink
      label={t("open")}
      hint={t("openHint")}
      onPress={() => router.push({ pathname: "/groups/[id]/matches", params: { id: groupId } })}
    />
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  list: { gap: theme.space.md },
  row: { gap: theme.space.sm },
  combos: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    borderTopWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.border,
    paddingTop: 8,
  },
  comboCount: {
    color: colors.ink,
    fontFamily: theme.font.mono,
    fontSize: 11,
    backgroundColor: "#c9f5e2",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    overflow: "hidden",
  },
  comboEmojis: { flexShrink: 1, fontSize: 18 },
  meta: { borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 8, flexDirection: "row", justifyContent: "space-between", gap: theme.space.sm },
  detail: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 12, lineHeight: 20 },
  board: { gap: theme.space.sm },
  team: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  players: { flex: 1, minWidth: 0 },
  beside: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  besideName: { flexShrink: 1 },
  measure: { position: "absolute", left: 0, top: 0, opacity: 0, alignSelf: "flex-start" },
  avatars: { fontSize: 20 },
  stacked: { alignSelf: "flex-start" },
  name: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
  games: { flexDirection: "row", gap: 3, maxWidth: "60%", flexWrap: "wrap" },
  game: {
    minWidth: 26,
    paddingHorizontal: 3,
    borderRadius: 8,
    overflow: "hidden",
    textAlign: "center",
    color: colors.muted,
    fontFamily: theme.font.heading,
    fontSize: 25,
    lineHeight: 32,
    fontVariant: ["tabular-nums"],
  },
  setWon: { backgroundColor: colors.sun, color: colors.ink },
  captions: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: theme.space.sm,
    paddingBottom: theme.space.sm, borderBottomWidth: 2, borderColor: colors.border,
  },
  caption: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.8 },
  captionSet: { minWidth: 44, textAlign: "center" },
  detailTeam: { paddingVertical: theme.space.xs },
  rule: { borderTopWidth: 2, borderColor: colors.border, paddingTop: theme.space.sm + 4 },
  detailGame: { minWidth: 44, fontSize: 36, lineHeight: 46, borderRadius: 10 },
  winner: {
    flexDirection: "row", alignItems: "center", gap: theme.space.sm, flexWrap: "wrap",
    paddingTop: theme.space.sm + 4, borderTopWidth: 2, borderColor: colors.border,
  },
  chip: {
    overflow: "hidden", borderRadius: 99, paddingHorizontal: 10, paddingVertical: 2,
    backgroundColor: "#3ddc97", color: colors.ink, fontFamily: theme.font.mono, fontSize: 12,
  },
  winnerName: { flexShrink: 1, fontFamily: theme.font.bold },
  won: { color: colors.accent },
}));
