import { Ball } from "../components/ball";
import { useCallback, useEffect, useRef, useState } from "react";
import { Redirect, router, Stack, useLocalSearchParams, useFocusEffect, useIsFocused, type Href } from "expo-router";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { Action, Body, Card, GroupScreen, Heading, LoadingStatus, Screen, useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles } from "../theme";
import { supabase } from "./client";
import { useAuth } from "./provider";
import { useTranslations } from "use-intl";
import { isGroupDestination } from "./links";
import { chooseActiveGroup } from "../groups/active-group-choice";
import { rememberGroup, useRememberedGroup } from "../groups/active-group";
import { TabFrame } from "../components/tab-frame";
import { useGroupMatches, useGroupSeason } from "../competition/use-group-season";
import { MatchRow } from "../matches/matches";
import { HomeStats } from "../competition/home-stats";
import { HomeSeasonCard } from "../competition/home-season-card";
import { InvitePrompt } from "../groups/invite-prompt";
import { LiveMatchCard } from "../live/live-match-card";

type Group = { id: string; name: string; emoji: string };
type Player = { id: string; name: string; group_id: string };

export function AccountHome() {
  const { state } = useAuth();
  const { pick } = useLocalSearchParams<{ pick?: string }>();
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
  if (!settled && !failed && pick !== "1") {
    return (
      <Screen>
        <Stack.Screen options={{ headerShown: false }} />
        <LoadingStatus label={t("account.loadingGroups")} />
      </Screen>
    );
  }
  if (active && userId && pick !== "1" && !failed) {
    return <Home key={active.id} group={active} groups={groups ?? []} userId={userId} />;
  }
  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: t("account.title") }} />
      {active && <Action label={active.name} onPress={() => router.setParams({ pick: "0" })} />}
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
          <><Ball /><Body>{t("account.noGroups")}</Body></>
          <Body muted>{t("auth.recovery")}</Body>
        </>
      ) : (
        <>
          <Card>
            <Body muted>{t("account.activeGroup")}</Body>
            <Heading>{active.emoji} {active.name}</Heading>
            <Body>
              {players.find((player) => player.group_id === active.id)?.name ?? t("account.noPlayer")}
            </Body>
            <Action label={t("account.openGroup")} onPress={() => router.push(`/groups/${active.id}`)} />
            {/* Inicio no longer shows it: the group's settings are reached from here, as on the web. */}
            <Action outline label={groupsT("settings")} onPress={() => router.push(`/groups/${active.id}/settings`)} />
          </Card>
          {others.length > 0 && (
            <View style={{ gap: theme.space.sm }}>
              <Body muted>{t("account.otherGroups")}</Body>
              {others.map((group) => (
                <Action
                  key={group.id}
                  outline
                  label={t("account.switchTo", { emoji: group.emoji, name: group.name })}
                  onPress={() => {
                    if (userId) rememberGroup(userId, group.id);
                    router.setParams({ pick: "0" });
                  }}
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

/** Only mounted after membership is freshly confirmed for the focused account. */
function Home({ group, groups, userId }: { group: Group; groups: Group[]; userId: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const { state, refresh, refreshing, retry } = useGroupMatches(group.id);
  // The header's boxes and the season card share one read of the season.
  const season = useGroupSeason(group.id);
  // Back on Inicio after a match or a vote: read the season again, so both are current.
  const shown = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (shown.current) season.refresh();
      shown.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `refresh` is a new function every render; the load it runs is keyed by the group.
    }, [group.id]),
  );
  const t = useTranslations();
  const data = state.status === "ready" ? state.data : null;
  const players = new Map(data?.players.map((player) => [player.id, player]));
  // A match needs four players: until then the empty Inicio asks to invite them.
  const needsPlayers = players.size < 4;
  return (
    <TabFrame tab="home" id={group.id} name={group.name} emoji={group.emoji}
      summary={data ? t("matches.home.summary", { matches: data.matches.length, players: players.size }) : undefined}
      stats={<HomeStats state={season.state} userId={userId} />}>
      <GroupScreen
        stale={state.status === "ready" && state.stale}
        refreshing={refreshing}
        refresh={() => {
          refresh();
          season.refresh();
        }}
      >
        <LiveMatchCard userId={userId} groups={groups} />
        <InvitePrompt group={group} />
        {data ? (
          <>
            {data.matches.length === 0 && (
              <View style={styles.empty}>
                <Ball />
                <Text style={[ui.body, ui.muted, styles.centred]}>{t("matches.home.empty")}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(needsPlayers ? `/groups/${group.id}/invite` : `/groups/${group.id}/matches/new`)}
                  style={({ pressed }) => [styles.cta, pressed && ui.pressed]}
                >
                  <Text style={ui.actionText}>{needsPlayers ? t("groups.invite.title") : t("matches.home.createFirst")}</Text>
                </Pressable>
                {!needsPlayers && <Text style={[ui.body, ui.muted, styles.centred, styles.hint]}>{t("matches.home.addAnywhere")}</Text>}
              </View>
            )}
            {season.state.status === "ready" && <HomeSeasonCard data={season.state.data} userId={userId} />}
            {data.matches.length > 0 && (
              <View style={styles.matches}>
                <View style={styles.headingRow}>
                  <Text accessibilityRole="header" style={styles.heading}>{t("matches.title")}</Text>
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => router.push(`/groups/${group.id}/matches`)}
                    style={({ pressed }) => [styles.viewAll, pressed && ui.pressed]}
                  >
                    <Text style={styles.viewAllText}>{t("matches.home.viewAll").toUpperCase()}</Text>
                  </Pressable>
                </View>
                {data.matches.slice(0, 10).map((match) => <MatchRow key={match.id} groupId={group.id} match={match} players={players} combos={data.combos.get(match.id)} />)}
              </View>
            )}
          </>
        ) : state.status === "loading" ? <LoadingStatus label={t("native.matches.loading")} /> : (
          <>
            <Body>{t(state.status === "missing" ? "native.season.missingGroup" : "native.matches.failed")}</Body>
            <Action outline label={t("common.retry")} onPress={retry} />
          </>
        )}
      </GroupScreen>
    </TabFrame>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    empty: { alignItems: "center", gap: theme.space.md, paddingVertical: theme.space.sm },
    centred: { textAlign: "center" },
    hint: { maxWidth: 300, fontSize: 14, lineHeight: 20 },
    // The web's inline call to action: as wide as its words, not the screen.
    cta: {
      minHeight: 48,
      justifyContent: "center",
      paddingHorizontal: 20,
      borderRadius: theme.control,
      borderWidth: 3,
      borderColor: colors.ink,
      backgroundColor: colors.sun,
      boxShadow: colors.shadow,
    },
    matches: { gap: theme.space.md },
    headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm, marginBottom: -theme.space.sm },
    heading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
    viewAll: { minHeight: 44, justifyContent: "center" },
    viewAllText: { color: colors.accent, fontFamily: theme.font.mono, fontSize: 12, letterSpacing: 0.6 },
  }),
);
