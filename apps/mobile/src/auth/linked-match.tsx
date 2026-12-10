import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { router } from "expo-router";
import { mapMatch } from "@padelaso/data/mappers";
import { listGroupPlayers, type PlayerSummary } from "@padelaso/data/queries";
import type { Match } from "@padelaso/domain/types";
import { Action, Body, Card, Heading, Screen } from "../components/ui";
import { useFormatter, useTranslations } from "use-intl";
import { useAuth } from "./provider";
import { supabase } from "./client";
import { pendingPath } from "./links";
import { MatchCompetition } from "../competition/match-competition";
import { settleFinishedMatch } from "../competition/finished-match";
import { MatchScoreboard, MatchWinner } from "../matches/matches";
import { ShareCardButton } from "../cards/share-card";
import { useGroupChange } from "../groups/group-changes";

/** The match, or null when it doesn't exist or RLS hides it. */
async function readMatch(id: string, signal?: AbortSignal): Promise<Match | null> {
  if (!supabase) return null;
  let query = supabase.from("matches").select("*").eq("id", id);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data ? mapMatch(data) : null;
}

/** The match and its group's players, for the teams' names; null as readMatch. */
async function readMatchDetail(id: string, signal: AbortSignal) {
  const match = await readMatch(id, signal);
  if (!match || !supabase) return null;
  const players = await listGroupPlayers(supabase, match.groupId);
  return { match, players: new Map(players.map((player) => [player.id, player])) };
}

export function LinkedMatch({ id }: { id: string }) {
  const { controller, state } = useAuth();
  const t = useTranslations("native");
  const common = useTranslations("common");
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
  const valid = !!supabase && !!pendingPath(`/matches/${id}`);
  // Corrected on the edit screen, or found changed by someone else there: read the match again.
  useGroupChange(match?.groupId ?? "", () => setAttempt((value) => value + 1));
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
        setMatch(data?.match ?? null);
        if (data) setPlayers(data.players);
        setStatus(data ? "ready" : "missing");
      },
      () => {
        if (!abort.signal.aborted) setStatus("failed");
      },
    );
    return () => abort.abort();
  }, [id, valid, state.session?.user.id, attempt]);
  const back = async () => {
    await controller?.dismissPending();
    router.replace("/");
  };
  return (
    <Screen>
      <Heading>{t("titles.match")}</Heading>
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
        <Card>
          <Body>
            {format.dateTime(new Date(match.date), { dateStyle: "medium", timeStyle: "short" })}
            {match.courtNumber ? ` · ${t("match.court", { number: match.courtNumber })}` : ""}
          </Body>
          <MatchScoreboard match={match} players={players} stale={scoreStale} />
          {match.sets.length === 0 && (
            <Body>{t("match.noScore")}</Body>
          )}
          {!scoreStale && <MatchWinner match={match} players={players} />}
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
      )}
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
      {match && match.finishedAt !== null && !scoreStale && (
        <ShareCardButton
          card="match"
          groupId={match.groupId}
          params={{ match: match.id }}
          link={{ kind: "match", groupId: match.groupId, matchId: match.id }}
        />
      )}
      {match && (
        <MatchCompetition
          key={match.id}
          match={match}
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
      <Action
        label={t("app.backToAccount")}
        onPress={() => {
          void back();
        }}
      />
    </Screen>
  );
}
