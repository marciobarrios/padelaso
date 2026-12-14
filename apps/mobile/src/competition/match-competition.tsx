import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { finishMatch, getMemberGroupSettings } from "@padelaso/data/queries";
import { liveMatchNote } from "@padelaso/domain/elo-display";
import type { Match } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Action, Body, useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles } from "../theme";
import { useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { MatchRatingCard } from "./match-elo";
import { useGroupElo } from "./use-group-season";

/**
 * What a match means for the competition: «Finalizar partido» while
 * live scoring is open, and once finished its season points and «Variación de
 * Elo». `onFinished` gets the finish time the server stored; «Finalizando…»
 * shows until it settles.
 */
export function MatchCompetition({
  match,
  ratingsRevision,
  scoreCurrent,
  onFinished,
}: {
  match: Match;
  /** Changes when another of the group's matches was edited: replaying it can change this one's ratings. */
  ratingsRevision: number;
  /** False when the score couldn't be read again after finishing: Elo waits for it. */
  scoreCurrent: boolean;
  onFinished: (finishedAt: string) => Promise<void>;
}) {
  const t = useTranslations("native.match");
  return (
    <>
      {match.finishedAt === null ? (
        <LiveMatch match={match} onFinished={onFinished} />
      ) : !scoreCurrent ? (
        // The ratings used the server's final score; don't show them beside one that may miss a set.
        <Body muted>{t("eloAfterScore")}</Body>
      ) : (
        // Mounted once finished, so it reads the rating history the finish replayed, and again
        // whenever a re-read brings other teams, score or date (MAR-499) or follows an edit to
        // another of the group's matches (MAR-505): the ratings were replayed. One key, one read.
        <FinishedMatchElo key={`${ratingsRevision}:${ratingInputs(match)}`} match={match} />
      )}
    </>
  );
}

/** What the match's rating changes are computed from: when it differs, the card reads the history again. */
function ratingInputs(match: Match) {
  return JSON.stringify([match.date, match.team1, match.team2, match.sets]);
}

/** Live scoring still open: it only counts for the season once finished. */
function LiveMatch({
  match,
  onFinished,
}: {
  match: Match;
  onFinished: (finishedAt: string) => Promise<void>;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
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

function FinishedMatchElo({ match }: { match: Match }) {
  const styles = useStyles();
  const { state, refreshing, refresh, retry } = useGroupElo(match.groupId);
  const t = useTranslations("native");
  const common = useTranslations("common");
  const data = state.status === "ready" ? state.data : null;
  const stale = state.status === "ready" && state.stale;
  if (state.status === "loading" || refreshing) return <Body muted>{t("elo.loading")}</Body>;
  if (state.status === "missing") return <Body muted>{t("season.missingGroup")}</Body>;
  if (data && !stale) {
    return (
      <MatchRatingCard
        match={match}
        events={data.elo.events}
        players={new Map(data.players.map((player) => [player.id, player]))}
        seasonsEnabled={data.seasons.seasonsEnabled}
        timeZone={data.seasons.timezone}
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

const useStyles = themedStyles((colors) => StyleSheet.create({
  live: { gap: theme.space.md - 4 },
  retry: { gap: theme.space.sm },
  text: { color: colors.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
  strong: { fontWeight: "600" },
  muted: { color: colors.muted },
}));
