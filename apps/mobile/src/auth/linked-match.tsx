import { useEffect, useRef, useState } from "react";
import { Alert, AppState, Text, View } from "react-native";
import { useColors, theme } from "../theme";
import { router } from "expo-router";
import { deleteMatch, isUuid, type PlayerSummary } from "@padelaso/data/queries";
import type { Match } from "@padelaso/domain/types";
import { Action, Body, Card, ErrorText, Screen } from "../components/ui";
import { useFormatter, useTranslations } from "use-intl";
import { useAuth } from "./provider";
import type { AuthController } from "./controller";
import { supabase } from "./client";
import { pendingPath } from "./links";
import { MatchCompetition } from "../competition/match-competition";
import { settleFinishedMatch } from "../competition/finished-match";
import { MatchScoreboard, MatchWinner } from "../matches/matches";
import { MatchRivalryLines } from "../matches/match-rivalry-lines";
import { MatchEvents } from "../matches/match-events";
import { MatchVoting } from "../matches/match-voting";
import { ShareCardButton } from "../cards/share-card";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { readMatch, readMatchDetail } from "../matches/read-match";
import { LiveMatchChoice } from "../live/live-match-card";

/** Back to the group's match list, read again: the match is gone (MAR-452, MAR-502). */
export function backToMatchList(controller: AuthController | null, matchId: string, groupId: string) {
  announceGroupChange(groupId);
  // A link to this match that brought the user here stops opening it.
  const link = pendingPath(`/matches/${matchId}`);
  if (link) void controller?.dismissPending(link);
  // The list this screen was opened from, or a fresh one in its place after a link.
  router.dismissTo({ pathname: "/groups/[id]/matches", params: { id: groupId } });
}

/**
 * `listGroup` is the group whose match list opened this screen: if the match
 * is gone by the time it loads, deleted on another device, that list is where
 * the user goes back to.
 */
export function LinkedMatch({ id, listGroup }: { id: string; listGroup?: string }) {
  const { controller, state } = useAuth();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const matchesT = useTranslations("matches");
  const format = useFormatter();
  const [match, setMatch] = useState<Match | null>(null);
  const [players, setPlayers] = useState<ReadonlyMap<string, PlayerSummary>>(new Map());
  const [status, setStatus] = useState<
    "loading" | "missing" | "failed" | "ready"
  >("loading");
  const [attempt, setAttempt] = useState(0);
  // After finishing, the re-read failed: the score shown may miss a set.
  const [scoreStale, setScoreStale] = useState(false);
  const [rereading, setRereading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const mounted = useMounted();
  // The group of the match last shown: if a later read finds it gone, it was deleted elsewhere.
  const shownGroup = useRef<string | null>(listGroup && isUuid(listGroup) ? listGroup : null);
  const valid = !!supabase && !!pendingPath(`/matches/${id}`);
  // Bumped by the first read after any of the group's matches changed on this device: its Elo
  // card reads the replayed ratings once, after that read (MAR-505).
  const [ratingsRevision, setRatingsRevision] = useState(0);
  const groupChanged = useRef(false);
  // Corrected on the edit screen, or found changed by someone else there: read the match again.
  useGroupChange(match?.groupId ?? "", () => {
    groupChanged.current = true;
    setAttempt((value) => value + 1);
  });
  // Corrected on another device while the app was in the background: read it again on return.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setAttempt((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    if (!supabase || !valid) return;
    // No optimistic data: a valid UUID is not authorization. RLS decides access.
    readMatchDetail(id, abort.signal).then(
      (data) => {
        if (abort.signal.aborted) return;
        if (!data && shownGroup.current) {
          backToMatchList(controller, id, shownGroup.current);
          return;
        }
        if (data) shownGroup.current = data.match.groupId;
        setMatch(data?.match ?? null);
        if (data && groupChanged.current) {
          groupChanged.current = false;
          setRatingsRevision((value) => value + 1);
        }
        if (data) setPlayers(data.players);
        setStatus(data ? "ready" : "missing");
      },
      () => {
        if (!abort.signal.aborted) setStatus("failed");
      },
    );
    return () => abort.abort();
  }, [id, valid, state.session?.user.id, attempt, controller]);
  const remove = async (target: Match) => {
    if (!supabase) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await deleteMatch(supabase, target.id);
    } catch {
      if (mounted.current) {
        setDeleting(false);
        setDeleteFailed(true);
      }
      return;
    }
    if (mounted.current) backToMatchList(controller, target.id, target.groupId);
    else announceGroupChange(target.groupId);
  };
  // A second, explicit tap in the system dialog: one stray tap never deletes a match.
  const confirmDelete = (target: Match) =>
    Alert.alert(matchesT("detail.deleteTitle"), matchesT("detail.deleteDescription"), [
      { text: common("cancel"), style: "cancel" },
      { text: common("delete"), style: "destructive", onPress: () => void remove(target) },
    ]);
  const back = async () => {
    await controller?.dismissPending();
    router.replace("/");
  };
  const colors = useColors();
  const creator = match?.createdBy && [...players.values()].find((player) => player.userId === match.createdBy);
  const date = match && format.dateTime(new Date(match.date), { weekday: "short", day: "numeric", month: "short" });
  return (
    <Screen>
      {valid && status === "loading" && (
        <Body>{t("match.checking")}</Body>
      )}
      {(!valid || status === "missing") && (
        <Body>{t("match.missing")}</Body>
      )}
      {status === "failed" && (
        <>
          <Body>{t("match.checkFailed")}</Body>
          <Action
            label={common("retry")}
            onPress={() => {
              setMatch(null);
              setStatus("loading");
              setAttempt((value) => value + 1);
            }}
          />
        </>
      )}
      {match && (
        <View style={{ marginTop: -22, marginHorizontal: -16, paddingHorizontal: 16, paddingBottom: 24, gap: 12, backgroundColor: colors.court, borderBottomWidth: 3, borderColor: colors.line }}>
          <Text style={{ color: "white", fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.9, textTransform: "uppercase" }}>
            {/* Cape's kicker: the short day in yellow, then who logged it and the court. */}
            <Text style={{ color: colors.sun }}>{date}</Text>
            {creator ? ` · ${matchesT("card.creator", { name: creator.name })}` : ""}
            {match.courtNumber ? ` · ${t("match.court", { number: match.courtNumber })}` : ""}
          </Text>
          <Card>
          <MatchScoreboard match={match} players={players} stale={scoreStale} detail />
          {match.sets.length === 0 && (
            <Body>{t("match.noScore")}</Body>
          )}
          {!scoreStale && <MatchWinner match={match} players={players} />}
          {!scoreStale && <MatchRivalryLines match={match} players={players} revision={attempt} />}
          {scoreStale && (
            <>
              <Body muted>{t("match.scoreStale")}</Body>
              <Action
                label={common("retry")}
                disabled={rereading}
                onPress={() => {
                  setRereading(true);
                  void readMatch(match.id)
                    .then((fresh) => {
                      if (!fresh) return;
                      setMatch(fresh);
                      setScoreStale(false);
                    })
                    .catch(() => {})
                    .finally(() => setRereading(false));
                }}
              />
            </>
          )}
          </Card>
          {match.finishedAt !== null && !scoreStale && (
            <ShareCardButton
              card="match"
              groupId={match.groupId}
              params={{ match: match.id }}
              link={{ kind: "match", groupId: match.groupId, matchId: match.id }}
            />
          )}
        </View>
      )}
      {match && state.session && <LiveMatchChoice userId={state.session.user.id} match={match} />}
      {match && (
        <Action
          outline
          label={t("match.edit")}
          onPress={() =>
            router.push({
              pathname: "/groups/[id]/matches/[matchId]/edit",
              params: { id: match.groupId, matchId: match.id },
            })
          }
        />
      )}
      {match && (
        <MatchCompetition
          key={match.id}
          match={match}
          ratingsRevision={ratingsRevision}
          scoreCurrent={!scoreStale}
          onFinished={async (finishedAt) => {
            // The screen stays on «Finalizando…» until the score is read again, so the
            // Elo changes never sit next to a score that may be missing a set.
            const settled = await settleFinishedMatch(match, finishedAt, (matchId) => readMatch(matchId));
            setMatch((current) => (current?.id === settled.match.id ? settled.match : current));
            setScoreStale(!settled.current);
          }}
        />
      )}
      {match && <MatchVoting match={match} players={players} revision={attempt} />}
      {match && <MatchEvents match={match} players={players} revision={attempt} />}
      {match && (
        <Action
          destructive
          label={deleting ? t("match.deleting") : matchesT("detail.deleteTitle")}
          disabled={deleting}
          onPress={() => confirmDelete(match)}
        />
      )}
      {deleteFailed && <ErrorText>{t("match.deleteFailed")}</ErrorText>}
      <Action
        label={t("app.backToAccount")}
        onPress={() => {
          void back();
        }}
      />
    </Screen>
  );
}
