import { useEffect, useRef } from "react";
import { AppState, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { getMatchTeamSlots, getSetWins, type MatchTeamSlot, type TeamSlotPlayer } from "@padelaso/domain/matches";
import type { Match } from "@padelaso/domain/types";
import { Action, Body, Screen, TextLink, styles as ui } from "../components/ui";
import { useGroupMatches } from "../competition/use-group-season";
import { useGroupChange } from "../groups/group-changes";
import { useTeamName } from "../i18n/team";
import { theme } from "../theme";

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
function winnerOf(match: Match): 1 | 2 | null {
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
}: {
  match: Match;
  players: Players;
  stale?: boolean;
  /** False inside a list row whose own label already says the score, so TalkBack doesn't stop on it twice. */
  spoken?: boolean;
}) {
  const teamLabel = useTeamLabel();
  const score = useScoreSummary();
  const winner = stale ? null : winnerOf(match);
  const teams = [
    { team: 1 as const, slots: getMatchTeamSlots(match.team1, players) },
    { team: 2 as const, slots: getMatchTeamSlots(match.team2, players) },
  ];
  return (
    <View
      style={styles.board}
      {...(spoken
        ? { accessible: true, accessibilityLabel: score(match, players) }
        : { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" as const })}
    >
      {teams.map(({ team, slots }) => (
        <View key={team} style={styles.team}>
          {/* Avatars above the names, so five sets still leave the names room on a narrow phone. */}
          <View style={styles.players}>
            <Text style={styles.avatars} maxFontSizeMultiplier={1.5}>
              {slots.map(({ player }) => player?.emoji ?? "👤").join("")}
            </Text>
            <Text style={[styles.name, winner === team && styles.won]}>{teamLabel(slots)}</Text>
          </View>
          <View style={styles.games}>
            {match.sets.map((set, index) => {
              const games = team === 1 ? set.team1Score : set.team2Score;
              const other = team === 1 ? set.team2Score : set.team1Score;
              return (
                <Text key={index} style={[styles.game, games > other && styles.won]} maxFontSizeMultiplier={1.5}>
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

/** «🏆 Ana y Luis» under the score, as on the web; nothing for a draw. */
export function MatchWinner({ match, players }: { match: Match; players: Players }) {
  const t = useTranslations("native.matches");
  const teamLabel = useTeamLabel();
  const winner = winnerOf(match);
  if (!winner) return null;
  const slots = getMatchTeamSlots(winner === 1 ? match.team1 : match.team2, players);
  return <Text style={[ui.body, styles.won]}>{t("winner", { team: teamLabel(slots) })}</Text>;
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
  const format = useFormatter();
  const summary = useMatchSummary();
  if (state.status === "loading")
    return (
      <Screen>
        <Body>{t("matches.loading")}</Body>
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
      {state.stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body muted>{t("season.stale")}</Body>
        </View>
      )}
      <Action
        label={matches("newMatch")}
        onPress={() => router.push({ pathname: "/groups/[id]/matches/new", params: { id } })}
      />
      {data.matches.length === 0 ? (
        <Body muted>{matches("list.empty")}</Body>
      ) : (
        <View style={styles.list}>
          {data.matches.map((match) => (
            <Pressable
              key={match.id}
              accessibilityRole="button"
              accessibilityLabel={summary(match, players)}
              accessibilityHint={t("matches.rowHint")}
              onPress={() => router.push({ pathname: "/matches/[id]", params: { id: match.id, group: id } })}
              style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
            >
              <View style={styles.meta}>
                <Text style={styles.detail}>
                  {format.dateTime(new Date(match.date), MATCH_DAY)}
                </Text>
                {match.courtNumber ? (
                  <Text style={styles.detail}>{t("match.court", { number: match.courtNumber })}</Text>
                ) : null}
              </View>
              <MatchScoreboard match={match} players={players} spoken={false} />
              {match.finishedAt === null && <Text style={styles.detail}>{t("match.live")}</Text>}
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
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

const styles = StyleSheet.create({
  note: { backgroundColor: theme.color.surface, borderRadius: theme.radius, padding: theme.space.md },
  list: { gap: theme.space.sm },
  row: { gap: theme.space.sm },
  meta: { flexDirection: "row", justifyContent: "space-between", gap: theme.space.sm },
  detail: { color: theme.color.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
  board: { gap: theme.space.sm },
  team: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  players: { flex: 1, minWidth: 0 },
  avatars: { fontSize: 20 },
  name: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 16, lineHeight: 22 },
  games: { flexDirection: "row", gap: theme.space.sm },
  game: {
    minWidth: 20,
    textAlign: "center",
    color: theme.color.muted,
    fontFamily: theme.font.heading,
    fontSize: 20,
    lineHeight: 26,
    fontVariant: ["tabular-nums"],
  },
  won: { color: theme.color.accent },
});
