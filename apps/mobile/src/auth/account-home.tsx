import { useCallback, useEffect, useState } from "react";
import { Redirect, router, useFocusEffect, useIsFocused, type Href } from "expo-router";
import { Action, Body, Card, Heading, Screen } from "../components/ui";
import { supabase } from "./client";
import { useAuth } from "./provider";
import { useTranslations } from "use-intl";
import { isGroupDestination } from "./links";

type Group = { id: string; name: string; emoji: string };
type Player = { id: string; name: string; group_id: string };

export function AccountHome() {
  const { state } = useAuth();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const groupsT = useTranslations("groups");
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const userId = state.session?.user.id;
  // Reloads on focus, so a group created or joined from here shows when coming back.
  const focused = useIsFocused();
  useEffect(() => {
    if (!supabase || !userId || !focused) return;
    const client = supabase;
    const abort = new AbortController();
    void Promise.all([
      client.from("groups").select("id,name,emoji").abortSignal(abort.signal),
      client
        .from("players")
        .select("id,name,group_id")
        .eq("user_id", userId)
        .abortSignal(abort.signal),
    ])
      .then(([groupResult, playerResult]) => {
        if (abort.signal.aborted) return;
        if (groupResult.error || playerResult.error) {
          setFailed(true);
          return;
        }
        setGroups(groupResult.data);
        setPlayers(playerResult.data);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [userId, attempt, focused]);
  // A group link opens over this screen, so back returns here; the layout clears it once reached.
  const groupLink = state.pending && isGroupDestination(state.pending) ? state.pending : null;
  useFocusEffect(
    useCallback(() => {
      if (groupLink) router.push(groupLink as Href);
    }, [groupLink]),
  );
  if (state.pending && !groupLink) return <Redirect href={state.pending as Href} />;
  return (
    <Screen>
      <Heading>{t("account.title")}</Heading>
      <Body>{state.session?.user.email ?? t("account.signedIn")}</Body>
      {failed ? (
        <>
          <Body>{t("account.groupsFailed")}</Body>
          <Action
            label={common("retry")}
            onPress={() => {
              setFailed(false);
              setGroups(null);
              setPlayers([]);
              setAttempt((value) => value + 1);
            }}
          />
        </>
      ) : groups === null ? (
        <Body>{t("account.loadingGroups")}</Body>
      ) : groups.length === 0 ? (
        <>
          <Body>{t("account.noGroups")}</Body>
          <Body muted>{t("auth.recovery")}</Body>
        </>
      ) : (
        groups.map((group) => (
          <Card key={group.id}>
            <Heading>
              {group.emoji} {group.name}
            </Heading>
            <Body>
              {players.find((player) => player.group_id === group.id)?.name ??
                t("account.noPlayer")}
            </Body>
            <Action
              label={t("account.openGroup")}
              onPress={() => router.push(`/groups/${group.id}`)}
            />
          </Card>
        ))
      )}
      {groups !== null && (
        <>
          <Action
            label={groupsT("createGroup")}
            outline={groups.length > 0}
            onPress={() => router.push("/groups/new")}
          />
          <Action
            label={groupsT("onboarding.joinWithCode")}
            outline
            onPress={() => router.push("/groups/join")}
          />
        </>
      )}
      <Action
        label={t("account.settings")}
        onPress={() => router.push("/settings")}
      />
    </Screen>
  );
}
