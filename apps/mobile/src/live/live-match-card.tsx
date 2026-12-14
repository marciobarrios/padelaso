import { useEffect, useState } from "react";
import { Alert, AppState } from "react-native";
import { router, useIsFocused } from "expo-router";
import { useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { Match } from "@padelaso/domain/types";
import { Action, Body, Card } from "../components/ui";
import { readMatchDetail } from "../matches/read-match";
import { MatchScoreboard } from "../matches/matches";
import { useGroupChange } from "../groups/group-changes";
import { chooseLiveMatch, clearLiveMatch, useLiveMatch } from "./live-match";

type Group = { id: string; name: string; emoji: string };
type Detail = { match: Match; players: ReadonlyMap<string, PlayerSummary> };
/** The last read, for the match it was made for; another live match reads afresh. */
type Read = { matchId: string; status: "missing" | "failed" | "ready"; detail: Detail | null };

/**
 * The account screen's card for the live match: always there, so the user sees
 * which match the phone scores, whichever group is active. Only its own buttons
 * change it; a finished, deleted or hidden match stays until the user removes it.
 */
export function LiveMatchCard({ userId, groups }: { userId: string; groups: readonly Group[] }) {
  const t = useTranslations("native");
  const common = useTranslations("common");
  const live = useLiveMatch(userId);
  const focused = useIsFocused();
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);
  const matchId = live?.matchId;
  useGroupChange(live?.groupId ?? "", () => setAttempt((value) => value + 1));
  useEffect(() => {
    if (!focused) return;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setAttempt((value) => value + 1);
    });
    return () => subscription.remove();
  }, [focused]);
  useEffect(() => {
    if (!matchId || !focused) return;
    const abort = new AbortController();
    readMatchDetail(matchId, abort.signal).then(
      (data) => {
        if (abort.signal.aborted) return;
        setRead({ matchId, status: data ? "ready" : "missing", detail: data });
      },
      () => {
        // A failed re-read keeps the match shown, if there was one.
        if (!abort.signal.aborted)
          setRead((last) => (last?.matchId === matchId && last.detail ? last : { matchId, status: "failed", detail: null }));
      },
    );
    return () => abort.abort();
  }, [matchId, focused, attempt]);
  if (live === undefined) return null;
  if (live === null)
    return (
      <Card>
        <Body muted>{t("live.title")}</Body>
        <Body>{t("live.none")}</Body>
      </Card>
    );
  const current = read?.matchId === live.matchId ? read : null;
  const shown = current?.detail ?? null;
  const group = groups.find((item) => item.id === live.groupId);
  const remove = () => clearLiveMatch(userId, live.matchId);
  return (
    <Card>
      <Body muted>{t("live.title")}</Body>
      {group && (
        <Body>
          {group.emoji} {group.name}
        </Body>
      )}
      {current?.status === "failed" ? (
        <>
          <Body>{t("live.failed")}</Body>
          <Action
            outline
            label={common("retry")}
            onPress={() => {
              setRead(null);
              setAttempt((value) => value + 1);
            }}
          />
        </>
      ) : current?.status === "missing" ? (
        <Body>{t("live.missing")}</Body>
      ) : !shown ? (
        <Body>{t("live.loading")}</Body>
      ) : (
        <>
          <MatchScoreboard match={shown.match} players={shown.players} />
          {shown.match.finishedAt !== null && <Body muted>{t("live.finished")}</Body>}
          <Action label={t("live.score")} onPress={() => router.push("/live")} />
          <Action outline label={t("match.open")} onPress={() => router.push(`/matches/${live.matchId}`)} />
        </>
      )}
      <Action outline label={t("live.remove")} onPress={remove} />
    </Card>
  );
}

/**
 * On a match in play: make it the live match, or stop using it. Replacing
 * another live match asks first, since scoring then goes to this one.
 */
export function LiveMatchChoice({ userId, match }: { userId: string; match: Match }) {
  const t = useTranslations("native");
  const common = useTranslations("common");
  const live = useLiveMatch(userId);
  if (live === undefined) return null;
  if (live?.matchId === match.id)
    return (
      <Card>
        <Body>{t("live.chosen")}</Body>
        {match.finishedAt === null && <Action label={t("live.score")} onPress={() => router.push("/live")} />}
        <Action outline label={t("live.remove")} onPress={() => clearLiveMatch(userId, match.id)} />
      </Card>
    );
  if (match.finishedAt !== null) return null;
  const choose = () => chooseLiveMatch(userId, { matchId: match.id, groupId: match.groupId });
  return (
    <Action
      outline
      label={t("live.choose")}
      onPress={() =>
        live
          ? Alert.alert(t("live.replaceTitle"), t("live.replaceDescription"), [
              { text: common("cancel"), style: "cancel" },
              { text: t("live.replace"), onPress: choose },
            ])
          : choose()
      }
    />
  );
}
