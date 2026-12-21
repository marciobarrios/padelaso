import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "use-intl";
import { router } from "expo-router";
import { getMatchDetail } from "@padelaso/data/queries";
import type { Match } from "@padelaso/domain/types";
import { Action, Body, LoadingStatus, Screen } from "../components/ui";
import { supabase } from "../auth/client";
import { backToMatchList } from "../auth/linked-match";
import { useAuth } from "../auth/provider";
import { useGroupRoster } from "../competition/use-group-season";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { RecordMatchForm } from "./record-match";

type Detail = { match: Match; version: number; stale: boolean };
type State = { status: "loading" | "missing" | "failed" } | { status: "ready"; detail: Detail };

/**
 * The match is gone: leaves the edit screen and the match detail under it
 * (its only way in), so after a link with no list behind them, Back never
 * shows the deleted match.
 */
function leaveDeletedMatch(controller: Parameters<typeof backToMatchList>[0], groupId: string, matchId: string) {
  router.dismiss();
  backToMatchList(controller, matchId, groupId);
}

/** The match with the version a save must name, as the caller sees it. */
async function loadDetail(groupId: string, matchId: string, stale: boolean): Promise<State> {
  if (!supabase) return { status: "missing" };
  try {
    const result = await getMatchDetail(supabase, groupId, matchId);
    if (result.status === "rejected") return { status: "missing" };
    return { status: "ready", detail: { match: result.match, version: result.version, stale } };
  } catch {
    return { status: "failed" };
  }
}

/**
 * Corrects a recorded match's day, court, teams and score (MAR-451), with the
 * recording form's own checks. Saves through update_match with the version
 * read here: if someone changed the match meanwhile, the save is refused and
 * the form starts again from the fresh match, saying so. If it was deleted
 * meanwhile, the phone goes back to the group's match list (MAR-502).
 */
export function EditMatchScreen({ groupId, matchId }: { groupId: string; matchId: string }) {
  const t = useTranslations("native");
  const common = useTranslations("common");
  const { controller } = useAuth();
  const roster = useGroupRoster(groupId);
  useGroupChange(groupId, roster.refresh);
  const [state, setState] = useState<State>({ status: "loading" });
  const mounted = useMounted();

  const read = useCallback(
    (stale: boolean) =>
      void loadDetail(groupId, matchId, stale).then((next) => {
        if (!mounted.current) return;
        // Read again after a refused save and found gone: deleted on another device meanwhile.
        if (stale && next.status === "missing") leaveDeletedMatch(controller, groupId, matchId);
        else setState(next);
      }),
    [groupId, matchId, mounted, controller],
  );

  useEffect(() => read(false), [read]);

  if (state.status === "loading" || roster.state.status === "loading")
    return (
      <Screen>
        <LoadingStatus label={t("match.checking")} />
      </Screen>
    );
  if (state.status === "missing" || roster.state.status === "missing")
    return (
      <Screen>
        <Body>{t("match.missing")}</Body>
      </Screen>
    );
  if (state.status === "failed" || roster.state.status === "failed")
    return (
      <Screen>
        <Body>{t("match.checkFailed")}</Body>
        <Action
          label={common("retry")}
          onPress={() => {
            setState({ status: "loading" });
            roster.retry();
            read(false);
          }}
        />
      </Screen>
    );
  if (state.status !== "ready" || roster.state.status !== "ready") return null;
  const { detail } = state;
  return (
    <RecordMatchForm
      // A fresh read starts the form again from what is saved now.
      key={detail.version}
      groupId={groupId}
      players={roster.state.data.players}
      seasonsEnabled={roster.state.data.group.seasonsEnabled}
      onPlayersChanged={roster.refresh}
      edit={{
        match: detail.match,
        version: detail.version,
        stale: detail.stale,
        onStale: () => {
          // The match screen behind this one shows the fresh match too.
          announceGroupChange(groupId);
          read(true);
        },
        onMissing: () => leaveDeletedMatch(controller, groupId, matchId),
      }}
    />
  );
}
