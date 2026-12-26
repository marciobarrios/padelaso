import { useEffect, useState, type ReactNode } from "react";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { listUpcomingMatches } from "@padelaso/data/queries";
import type { ScheduledMatch } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Action, Body, LoadingStatus, Screen } from "../components/ui";
import { settled } from "../writes/background";

/**
 * Reads one of the group's scheduled matches for the form in `children`, once:
 * the form keeps it even if it changes meanwhile. `ready` can still turn it down.
 */
export function WithScheduledMatch({
  groupId,
  id,
  ready = () => true,
  children,
}: {
  groupId: string;
  id: string;
  ready?: (match: ScheduledMatch) => boolean;
  children: (match: ScheduledMatch) => ReactNode;
}) {
  const t = useTranslations();
  const [match, setMatch] = useState<ScheduledMatch | "loading" | "failed" | null>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    let current = true;
    const client = supabase;
    // A sign-up made on Home just before may still be saving.
    settled().then(() => listUpcomingMatches(client, groupId)).then(
      (matches) => current && setMatch(matches.find((item) => item.id === id) ?? null),
      () => current && setMatch("failed"),
    );
    return () => {
      current = false;
    };
  }, [groupId, id, attempt]);

  if (match === "loading")
    return (
      <Screen>
        <LoadingStatus label={t("native.matches.loading")} />
      </Screen>
    );
  if (match === "failed")
    return (
      <Screen>
        <Body>{t("native.matches.failed")}</Body>
        <Action
          label={t("common.retry")}
          onPress={() => {
            setMatch("loading");
            setAttempt((value) => value + 1);
          }}
        />
      </Screen>
    );
  if (!match || !ready(match))
    return (
      <Screen>
        <Body>{t("matches.upcoming.noResultNeeded")}</Body>
        <Action label={t("matches.upcoming.backHome")} onPress={() => router.dismissTo("/")} />
      </Screen>
    );
  return children(match);
}
