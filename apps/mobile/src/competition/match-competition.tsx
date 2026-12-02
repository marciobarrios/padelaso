import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { finishMatch, listGroupPlayers, type PlayerSummary } from "@padelaso/data/queries";
import { DELETED_PLAYER_LABEL } from "@padelaso/domain/season-copy";
import type { Match } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Action, Body, styles as ui } from "../components/ui";
import { theme } from "../theme";
import { es } from "../strings";
import { MatchRatingCard } from "./match-elo";
import { useGroupElo } from "./use-group-season";

/**
 * What a match means for the competition: the teams, «Finalizar partido» while
 * live scoring is open, and once finished its season points and «Variación de
 * Elo». `onFinished` gets the finish time the server stored.
 */
export function MatchCompetition({
  match,
  onFinished,
}: {
  match: Match;
  onFinished: (finishedAt: string) => void;
}) {
  const { state, refreshing, refresh, retry } = useGroupElo(match.groupId);
  const [finishing, setFinishing] = useState(false);
  const [finishFailed, setFinishFailed] = useState(false);
  const data = state.status === "ready" ? state.data : null;
  const stale = state.status === "ready" && state.stale;
  // The teams need only the players: a failed rating history must not hide them.
  const [roster, setRoster] = useState<PlayerSummary[] | null>(null);
  useEffect(() => {
    let current = true;
    if (!supabase) return;
    listGroupPlayers(supabase, match.groupId).then(
      (list) => current && setRoster(list),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [match.groupId]);
  const players = new Map((data?.players ?? roster ?? []).map((player) => [player.id, player]));
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? DELETED_PLAYER_LABEL;
  const live = match.finishedAt === null;
  // Right after finishing, the old history would say the match doesn't count: wait for the new one.
  const loading = state.status === "loading" || refreshing;

  const finish = async () => {
    if (!supabase) return;
    setFinishing(true);
    setFinishFailed(false);
    try {
      const finishedAt = await finishMatch(supabase, match.id);
      onFinished(finishedAt);
      // Finishing replays the group's ratings in the same transaction.
      refresh();
    } catch {
      setFinishFailed(true);
    } finally {
      setFinishing(false);
    }
  };

  return (
    <>
      {(data || roster) && (
        <Body>
          {match.team1.map(nameOf).join(" y ")} contra {match.team2.map(nameOf).join(" y ")}
        </Body>
      )}
      {/* Live scoring still open: it only counts for the season once finished. */}
      {live && (
        <View style={[ui.card, styles.live]}>
          <Text style={styles.text}>
            <Text style={styles.strong}>🔴 Partido en juego. </Text>
            <Text style={styles.muted}>Cuenta para la temporada cuando lo finalices.</Text>
          </Text>
          <Action label={finishing ? es.finishing : es.finish} onPress={() => void finish()} disabled={finishing} />
          {finishFailed && (
            <Text accessibilityRole="alert" style={styles.text}>
              {es.finishFailed}
            </Text>
          )}
        </View>
      )}
      {!live && loading && <Body muted>{es.loadingElo}</Body>}
      {!live && !loading && state.status === "missing" && <Body muted>{es.missingGroup}</Body>}
      {!live && !loading && data && !stale && (
        <MatchRatingCard
          match={match}
          events={data.elo.events}
          players={players}
          seasonsEnabled={data.seasons.seasonsEnabled}
        />
      )}
      {!live && !loading && (state.status === "failed" || stale) && (
        <View style={styles.retry}>
          <Body muted>{es.eloFailed}</Body>
          <Action label={es.retry} onPress={stale ? refresh : retry} />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  live: { gap: theme.space.md - 4 },
  retry: { gap: theme.space.sm },
  text: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
  strong: { fontWeight: "600" },
  muted: { color: theme.color.muted },
});
