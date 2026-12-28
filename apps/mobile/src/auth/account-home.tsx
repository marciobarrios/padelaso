import { Ball } from "../components/ball";
import { Cover } from "../components/cover";
import { useCallback, useEffect, useRef, useState } from "react";
import { router, Stack, useFocusEffect, useIsFocused, useNavigation, type Href, type NativeStackNavigationProp } from "expo-router";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Action, Body, Card, GroupScreen, LoadingStatus, Screen, TextLink, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { theme, themedStyles } from "../theme";
import { supabase } from "./client";
import { useAuth } from "./provider";
import { useTranslations } from "use-intl";
import { isSampleGroup } from "@padelaso/domain/groups";
import { linkedHref, opensOverHome, withoutLinkedScreens } from "./links";
import { chooseActiveGroup } from "../groups/active-group-choice";
import { useRememberedGroup } from "../groups/active-group";
import { SAMPLE_GROUP, startExploring, useExploring } from "../groups/sample-group";
import { useGroupChange, useGroupLeft } from "../groups/group-changes";
import { TabFrame } from "../components/tab-frame";
import { useGroupMatches, useGroupSeason } from "../competition/use-group-season";
import { MatchRow } from "../matches/matches";
import { HomeStats } from "../competition/home-stats";
import { HomeSeasonCard } from "../competition/home-season-card";
import { WeekStreakCard } from "../competition/week-streak-card";
import { AdminHandoverNotice } from "../groups/admin-handover-notice";
import { InvitePrompt } from "../groups/invite-prompt";
import { UpcomingMatches } from "../matches/upcoming-matches";
import { LiveMatchCard } from "../live/live-match-card";

type Group = { id: string; name: string; emoji: string };

export function AccountHome() {
  const { controller, state } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, object | undefined>>>();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const nav = useTranslations("nav");
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState<Group[] | null>(null);
  // Once shown, the groups stay while a visit reads them again, and if that read fails, so coming
  // back never covers Home (MAR-810). What makes the old list wrong hides it: see `hideOld`.
  const [list, setList] = useState<"loading" | "shown" | "failed">("loading");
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
      Promise.resolve(client.from("groups").select("id,name,emoji").order("created_at").abortSignal(abort.signal))
        .then(({ data, error }) => {
          if (abort.signal.aborted) return;
          if (error) throw error;
          setGroups(data);
          setList("shown");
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
          setList((current) => (current === "shown" ? current : "failed"));
        });
    void read(1);
    return () => abort.abort();
  }, [userId, attempt, focused]);
  const hideOld = () => setList((current) => (current === "shown" ? "loading" : current));
  // Membership can change while the app is in the background: read it again on return, or, under
  // another screen, on the way back to this one.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      // The read in flight can't mark the list fresh any more, and the old
      // list is hidden in the same render as the new read starts.
      if (next === "active") {
        reading.current?.abort();
        hideOld();
        setAttempt((value) => value + 1);
      }
    });
    return () => subscription.remove();
  }, []);
  // The welcome screen isn't kept: they may have created their first group from it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only on leaving the screen with no groups
    if (!focused && groups?.length === 0) hideOld();
  }, [focused, groups]);
  const exploring = useExploring();
  const rememberedId = useRememberedGroup(userId);
  // A group created or joined since this read, or offered by the picker, which reads its own list.
  useEffect(() => {
    if (groups && rememberedId && !groups.some((group) => group.id === rememberedId)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hides the old list as its new read starts
      hideOld();
      setAttempt((value) => value + 1);
    }
    // Only when the choice changes: a group they left would read forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rememberedId]);
  useGroupLeft(
    useCallback((left: string) => {
      setGroups((current) => current && current.filter((group) => group.id !== left));
      // A read in flight may still have it.
      reading.current?.abort();
      setAttempt((value) => value + 1);
    }, []),
  );
  const settled = list === "shown" && groups !== null && rememberedId !== undefined;
  const active = settled ? chooseActiveGroup(groups, rememberedId) : null;
  // The link replaces the screens earlier links opened. A group or match opens over this screen, so
  // back returns here, and is done: coming back mustn't open it again. An invite takes this screen's
  // place and stays pending until its own way out.
  const { pending } = state;
  useFocusEffect(
    useCallback(() => {
      if (!pending) return;
      const history = navigation.getState();
      const routes = withoutLinkedScreens(history.routes);
      if (routes.length < history.routes.length)
        navigation.reset({ ...history, routes, index: history.index - (history.routes.length - routes.length) });
      const href = linkedHref(pending) as Href;
      if (opensOverHome(pending)) {
        router.push(href);
        void controller?.dismissPending(pending);
      } else router.replace(href);
    }, [pending, navigation, controller]),
  );
  if (pending && !opensOverHome(pending)) return null;
  if (exploring && userId) return <Home key={SAMPLE_GROUP.id} group={SAMPLE_GROUP} groups={[]} userId={userId} />;
  if (list === "failed") {
    return (
      <Cover>
        <Stack.Screen options={{ headerShown: false }} />
        <Ball size={96} />
        <Body>{t("account.groupsFailed")}</Body>
        <Action
          label={common("retry")}
          onPress={() => {
            setList("loading");
            setGroups(null);
            setAttempt((value) => value + 1);
          }}
        />
        {/* Offline, the phone still scores the live match. */}
        {userId && <LiveMatchCard userId={userId} groups={groups ?? []} />}
        <TextLink label={nav("settings")} onPress={() => router.push("/settings")} />
      </Cover>
    );
  }
  if (!settled) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        {/* The status bar's text is white: without a header it needs its own blue, as in TabFrame. */}
        <View style={[styles.statusBar, { height: insets.top }]} />
        <Screen>
          <LoadingStatus label={t("account.loadingGroups")} />
        </Screen>
      </>
    );
  }
  if (active && userId) return <Home key={active.id} group={active} groups={groups} userId={userId} />;
  return <Welcome />;
}

/** Signed in without a group: create one, join with a code or look around the sample, as the web's onboarding. */
function Welcome() {
  const styles = useStyles();
  const { state, controller } = useAuth();
  const t = useTranslations();
  return (
    <Cover>
      <Stack.Screen options={{ headerShown: false }} />
      <Card>
        <Ball size={84} />
        <View style={styles.welcome}>
          <Text accessibilityRole="header" style={[styles.heading, styles.centred]}>{t("groups.onboarding.welcome")}</Text>
          <Text style={[styles.intro, styles.centred]}>{t("groups.onboarding.intro")}</Text>
        </View>
        <Action icon="plus" label={t("groups.createGroup")} onPress={() => router.push("/groups/new")} />
        <Action outline icon="userPlus" label={t("groups.onboarding.joinWithCode")} onPress={() => router.push("/groups/join")} />
        <Action outline label={t("groups.sample.explore")} onPress={startExploring} />
        <View style={styles.links}>
          <TextLink label={t("nav.settings")} onPress={() => router.push("/settings")} />
          <TextLink label={t("native.settings.signOut")} disabled={state.busy} onPress={() => void controller?.signOut()} />
        </View>
      </Card>
      {/* Someone who signed in with another provider lands here without their groups (AUTH.md). */}
      <Body muted>{t("native.auth.recovery")}</Body>
    </Cover>
  );
}

/** Only mounted for the sample, or once a read confirms membership; stays mounted under the screens opened from it. */
function Home({ group, groups, userId }: { group: Group; groups: Group[]; userId: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  // Nothing in the sample can be changed: no scorer, invites or notifications.
  const sample = isSampleGroup(group.id);
  const { state, refresh, refreshing, retry } = useGroupMatches(group.id);
  // The header's boxes and the season card share one read of the season.
  const season = useGroupSeason(group.id);
  // A match finished or saved in the background can land after that read: read again then.
  useGroupChange(group.id, () => {
    refresh();
    season.refresh();
  });
  // Pull to refresh reads the invite prompt's members and the scheduled matches again too.
  const [pulls, setPulls] = useState(0);
  const refreshAll = () => {
    refresh();
    season.refresh();
    setPulls((value) => value + 1);
  };
  // Coming back reads everything again, with what was loaded still on screen. A group switched to
  // from another tab mounts this under it, so its first focus is a return too.
  const focused = useIsFocused();
  const shown = useRef(!focused);
  useFocusEffect(
    useCallback(() => {
      if (shown.current) refreshAll();
      shown.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `refreshAll` is a new function every render; this screen is keyed by its group.
    }, []),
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
        refresh={refreshAll}
      >
        {!sample && <LiveMatchCard userId={userId} groups={groups} />}
        {!sample && <AdminHandoverNotice key={group.id} groupId={group.id} />}
        {!sample && <InvitePrompt group={group} revision={pulls} />}
        {data && !sample && <UpcomingMatches group={data.group} players={players} userId={userId} played={data.matches.length > 0} revision={pulls} onUnknownPlayer={refresh} />}
        {data ? (
          <>
            {data.matches.length === 0 && !sample && (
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
            <WeekStreakCard matches={data.matches} timeZone={data.group.timezone} />
            {season.state.status === "ready" && <HomeSeasonCard data={season.state.data} userId={userId} />}
            {data.matches.length > 0 && (
              <View style={styles.matches}>
                <View style={styles.headingRow}>
                  <WholeWords accessibilityRole="header" label={t("matches.title")} style={styles.heading} />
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
    statusBar: { backgroundColor: colors.court },
    welcome: { gap: theme.space.sm },
    intro: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
    links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: theme.space.lg },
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
    headingRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: theme.space.sm, marginBottom: -theme.space.sm },
    heading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
    viewAll: { minHeight: 44, justifyContent: "center" },
    viewAllText: { color: colors.accent, fontFamily: theme.font.mono, fontSize: 12, letterSpacing: 0.6 },
  }),
);
