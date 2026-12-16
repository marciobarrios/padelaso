import { useCallback, useEffect, useRef, useState } from "react";
import { Redirect, router, useFocusEffect, useIsFocused, type Href } from "expo-router";
import { AppState, View } from "react-native";
import { Action, Body, Card, Heading, Screen } from "../components/ui";
import { theme } from "../theme";
import { supabase } from "./client";
import { useAuth } from "./provider";
import { useTranslations } from "use-intl";
import { isGroupDestination } from "./links";
import { chooseActiveGroup } from "../groups/active-group-choice";
import { rememberGroup, useRememberedGroup } from "../groups/active-group";
import { LiveMatchCard } from "../live/live-match-card";

type Group = { id: string; name: string; emoji: string };
type Player = { id: string; name: string; group_id: string };

export function AccountHome() {
  const { state } = useAuth();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const groupsT = useTranslations("groups");
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  // The groups show only once this visit's read settles: a group picked or
  // created meanwhile isn't in the old list, and a revoked one still is.
  const [fresh, setFresh] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reading = useRef<AbortController | null>(null);
  const userId = state.session?.user.id;
  // Reloads on focus, so a group created or joined from here shows when coming back.
  const focused = useIsFocused();
  useEffect(() => {
    if (!supabase || !userId || !focused) return;
    const client = supabase;
    const abort = new AbortController();
    reading.current = abort;
    const read = (retries: number): Promise<void> =>
      Promise.all([
        client.from("groups").select("id,name,emoji").order("created_at").abortSignal(abort.signal),
        client
          .from("players")
          .select("id,name,group_id")
          .eq("user_id", userId)
          .abortSignal(abort.signal),
      ])
        .then(([groupResult, playerResult]) => {
          if (abort.signal.aborted) return;
          if (groupResult.error || playerResult.error) throw groupResult.error ?? playerResult.error;
          setFailed(false);
          setGroups(groupResult.data);
          setPlayers(playerResult.data);
          setFresh(true);
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return;
          // The cause of MAR-405 is still unconfirmed: this line, in the
          // device log (Console.app or Xcode), is what a real-phone check reads.
          console.warn("[account-home] groups read failed", {
            appState: AppState.currentState,
            retriesLeft: retries,
            // Copied out: an Error's own fields don't survive the log's serializer.
            error:
              error && typeof error === "object"
                ? { ...error, name: (error as Error).name, message: (error as Error).message }
                : error,
          });
          // Signing in on iOS can put a system sheet («Save Password?») over the
          // app while this reads (MAR-405). A read that fails while the app is
          // away runs again when it's back, and one failure there is tried again
          // before the error shows.
          if (AppState.currentState !== "active") return;
          if (retries > 0) return read(retries - 1);
          setFailed(true);
        });
    void read(1);
    return () => {
      abort.abort();
      setFresh(false);
    };
  }, [userId, attempt, focused]);
  // Membership can change while the app is in the background: read it again on return.
  useEffect(() => {
    if (!focused) return;
    const subscription = AppState.addEventListener("change", (next) => {
      // The read in flight can't mark the list fresh any more, and the old
      // list is hidden in the same render as the new read starts.
      if (next === "active") {
        reading.current?.abort();
        setFresh(false);
        setAttempt((value) => value + 1);
      }
    });
    return () => subscription.remove();
  }, [focused]);
  const rememberedId = useRememberedGroup(userId);
  const settled = fresh && groups !== null && rememberedId !== undefined;
  const active = settled ? chooseActiveGroup(groups, rememberedId) : null;
  const others = active ? groups!.filter((group) => group.id !== active.id) : [];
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
      {userId && <LiveMatchCard userId={userId} groups={groups ?? []} />}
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
      ) : !settled ? (
        <Body>{t("account.loadingGroups")}</Body>
      ) : !active ? (
        <>
          <Body>{t("account.noGroups")}</Body>
          <Body muted>{t("auth.recovery")}</Body>
        </>
      ) : (
        <>
          <Card>
            <Body muted>{t("account.activeGroup")}</Body>
            <Heading>
              {active.emoji} {active.name}
            </Heading>
            <Body>
              {players.find((player) => player.group_id === active.id)?.name ?? t("account.noPlayer")}
            </Body>
            <Action label={t("account.openGroup")} onPress={() => router.push(`/groups/${active.id}`)} />
          </Card>
          {others.length > 0 && (
            <View style={{ gap: theme.space.sm }}>
              <Body muted>{t("account.otherGroups")}</Body>
              {others.map((group) => (
                <Action
                  key={group.id}
                  outline
                  label={t("account.switchTo", { emoji: group.emoji, name: group.name })}
                  onPress={() => userId && rememberGroup(userId, group.id)}
                />
              ))}
            </View>
          )}
        </>
      )}
      <Action
        label={groupsT("createGroup")}
        outline={!!groups?.length}
        onPress={() => router.push("/groups/new")}
      />
      <Action
        label={groupsT("onboarding.joinWithCode")}
        outline
        onPress={() => router.push("/groups/join")}
      />
      <Action
        label={t("account.settings")}
        onPress={() => router.push("/settings")}
      />
    </Screen>
  );
}
