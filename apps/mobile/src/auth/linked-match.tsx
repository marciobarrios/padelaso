import { useEffect, useState } from "react";
import { router } from "expo-router";
import { mapMatch } from "@padelaso/data/mappers";
import type { Match } from "@padelaso/domain/types";
import { Action, Body, Card, Heading, Screen } from "../components/ui";
import { useFormatter, useTranslations } from "use-intl";
import { useAuth } from "./provider";
import { supabase } from "./client";
import { pendingPath } from "./links";
import { MatchCompetition } from "../competition/match-competition";
import { settleFinishedMatch } from "../competition/finished-match";

/** The match, or null when it doesn't exist or RLS hides it. */
async function readMatch(id: string, signal?: AbortSignal): Promise<Match | null> {
  if (!supabase) return null;
  let query = supabase.from("matches").select("*").eq("id", id);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data ? mapMatch(data) : null;
}

export function LinkedMatch({ id }: { id: string }) {
  const { controller, state } = useAuth();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const format = useFormatter();
  const [match, setMatch] = useState<Match | null>(null);
  const [status, setStatus] = useState<
    "loading" | "missing" | "failed" | "ready"
  >("loading");
  const [attempt, setAttempt] = useState(0);
  // After finishing, the re-read failed: the score shown may miss a set.
  const [scoreStale, setScoreStale] = useState(false);
  const [rereading, setRereading] = useState(false);
  const valid = !!supabase && !!pendingPath(`/matches/${id}`);
  useEffect(() => {
    const abort = new AbortController();
    if (!supabase || !valid) return;
    // No optimistic data: a valid UUID is not authorization. RLS decides access.
    readMatch(id, abort.signal).then(
      (data) => {
        if (abort.signal.aborted) return;
        setMatch(data);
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
          {match.sets.map((set, index) => (
            <Body key={index}>
              {t("match.set", { number: index + 1, team1: set.team1Score, team2: set.team2Score })}
            </Body>
          ))}
          {match.sets.length === 0 && (
            <Body>{t("match.noScore")}</Body>
          )}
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
