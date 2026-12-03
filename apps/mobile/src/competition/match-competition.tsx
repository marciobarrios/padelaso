import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { finishMatch, getMemberGroupSettings, listGroupPlayers, type PlayerSummary } from "@padelaso/data/queries";
import { liveMatchNote } from "@padelaso/domain/elo-display";
import type { Match } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Action, Body, styles as ui } from "../components/ui";
import { theme } from "../theme";
import { useTranslations } from "use-intl";
import { useTeamName } from "../i18n/team";
import { useMessage } from "../i18n/message";
import { MatchRatingCard } from "./match-elo";
import { useGroupElo } from "./use-group-season";

/**
 * What a match means for the competition: the teams, «Finalizar partido» while
 * live scoring is open, and once finished its season points and «Variación de
 * Elo». `onFinished` gets the finish time the server stored; «Finalizando…»
 * shows until it settles.
 */
export function MatchCompetition({
  match,
  scoreCurrent,
  onFinished,
}: {
  match: Match;
  /** False when the score couldn't be read again after finishing: Elo waits for it. */
  scoreCurrent: boolean;
  onFinished: (finishedAt: string) => Promise<void>;
}) {
  const t = useTranslations("native.match");
  const teamName = useTeamName();
  const common = useTranslations("common");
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
  const nameOf = (playerId: string) => roster?.find((player) => player.id === playerId)?.name ?? common("deletedPlayer");

  return (
    <>
      {roster && (
        <Body>
          {t("teams", { team1: teamName(match.team1.map(nameOf)), team2: teamName(match.team2.map(nameOf)) })}
        </Body>
      )}
      {match.finishedAt === null ? (
        <LiveMatch match={match} onFinished={onFinished} />
      ) : !scoreCurrent ? (
        // The ratings used the server's final score; don't show them beside one that may miss a set.
        <Body muted>{t("eloAfterScore")}</Body>
      ) : (
        // Mounted once finished, so it reads the rating history the finish replayed.
        <FinishedMatchElo match={match} onPlayers={(list) => setRoster((current) => current ?? list)} />
      )}
    </>
  );
}

/** Live scoring still open: it only counts for the season once finished. */
function LiveMatch({
  match,
  onFinished,
}: {
  match: Match;
  onFinished: (finishedAt: string) => Promise<void>;
}) {
  // Whether finishing also counts for the season; until known, say only what holds for every group.
  const [seasonsEnabled, setSeasonsEnabled] = useState(false);
  useEffect(() => {
    let current = true;
    if (!supabase) return;
    getMemberGroupSettings(supabase, match.groupId).then(
      (group) => current && group && setSeasonsEnabled(group.seasonsEnabled),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [match.groupId]);
  const t = useTranslations("native.match");
  const m = useMessage();
  const [finishing, setFinishing] = useState(false);
  const [finishFailed, setFinishFailed] = useState(false);

  const finish = async () => {
    if (!supabase) return;
    setFinishing(true);
    setFinishFailed(false);
    try {
      await onFinished(await finishMatch(supabase, match.id));
    } catch {
      setFinishFailed(true);
      setFinishing(false);
    }
  };

  return (
    <View style={[ui.card, styles.live]}>
      <Text style={styles.text}>
        <Text style={styles.strong}>{t("live")} </Text>
        <Text style={styles.muted}>{m(liveMatchNote(seasonsEnabled, match.sets))}</Text>
      </Text>
      <Action label={finishing ? t("finishing") : t("finish")} onPress={() => void finish()} disabled={finishing} />
      {finishFailed && (
        <Text accessibilityRole="alert" style={styles.text}>
          {t("finishFailed")}
        </Text>
      )}
    </View>
  );
}

function FinishedMatchElo({ match, onPlayers }: { match: Match; onPlayers: (players: PlayerSummary[]) => void }) {
  const { state, refreshing, refresh, retry } = useGroupElo(match.groupId);
  const t = useTranslations("native");
  const common = useTranslations("common");
  const data = state.status === "ready" ? state.data : null;
  const stale = state.status === "ready" && state.stale;
  // If the teams line's own player read failed, these names fill it in.
  useEffect(() => {
    if (data) onPlayers(data.players);
  }, [data, onPlayers]);

  if (state.status === "loading" || refreshing) return <Body muted>{t("elo.loading")}</Body>;
  if (state.status === "missing") return <Body muted>{t("season.missingGroup")}</Body>;
  if (data && !stale) {
    return (
      <MatchRatingCard
        match={match}
        events={data.elo.events}
        players={new Map(data.players.map((player) => [player.id, player]))}
        seasonsEnabled={data.seasons.seasonsEnabled}
      />
    );
  }
  return (
    <View style={styles.retry}>
      <Body muted>{t("elo.failed")}</Body>
      <Action label={common("retry")} onPress={stale ? refresh : retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  live: { gap: theme.space.md - 4 },
  retry: { gap: theme.space.sm },
  text: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
  strong: { fontWeight: "600" },
  muted: { color: theme.color.muted },
});
