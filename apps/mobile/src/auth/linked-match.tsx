import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useColors, theme, themedStyles } from "../theme";
import { router, Stack, useIsFocused } from "expo-router";
import { deleteMatch, finishMatch, isUuid, type PlayerSummary } from "@padelaso/data/queries";
import { isSampleGroup } from "@padelaso/domain/groups";
import { yearIfEarlier } from "@padelaso/domain/seasons";
import type { RatingEvent } from "@padelaso/domain/elo";
import type { Match, MatchVote } from "@padelaso/domain/types";
import { TIME_ZONE } from "@padelaso/i18n";
import { Action, BackToAccount, Body, NoAccessActions, Screen } from "../components/ui";
import { HeaderAction, headerActions, headerDanger } from "../components/header-action";
import { useFormatter, useTranslations } from "use-intl";
import { useAuth } from "./provider";
import type { AuthController } from "./controller";
import { supabase } from "./client";
import { pendingPath } from "./links";
import { MatchCompetition } from "../competition/match-competition";
import { settleFinishedMatch } from "../competition/finished-match";
import { MatchScoreboard, MatchWinner } from "../matches/matches";
import { MatchRivalryLines } from "../matches/match-rivalry-lines";
import { MatchStory } from "../matches/match-story";
import { MatchEvents } from "../matches/match-events";
import { MatchInvitePrompt } from "../matches/match-invite-prompt";
import { MatchVoting } from "../matches/match-voting";
import { ComboCelebration, MatchCombos, useMatchCombos } from "../matches/match-combos";
import { ShareCardButton } from "../cards/share-card";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { readMatch, readMatchDetail } from "../matches/read-match";
import { LiveMatchChoice } from "../live/live-match-card";
import { chooseLiveMatch, useLiveMatch } from "../live/live-match";
import { WithTabBar } from "../components/tab-frame";
import { deleteInBackground, savedMatch, useUnsavedMatch } from "../matches/unsaved-matches";
import { inBackground, reportWriteFailure, settled } from "../writes/background";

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
  const record = useTranslations("native.record");
  // A match saving from the form shows at once under its retry key (unsaved-matches); once
  // saved, this screen moves to its ID and starts from what the form held while it reads it.
  const unsaved = useUnsavedMatch(id);
  const [seed] = useState(() => savedMatch(id));
  const [loadedMatch, setMatch] = useState<Match | null>(seed?.match ? { ...seed.match, id } : null);
  const [loadedPlayers, setPlayers] = useState<ReadonlyMap<string, PlayerSummary>>(seed?.players ?? new Map());
  const [status, setStatus] = useState<
    "loading" | "missing" | "failed" | "ready"
  >(seed ? "ready" : "loading");
  const saving = !!unsaved;
  // The tab bar opens Home over this screen: a save that settles behind it waits, and moves
  // this screen only once it's in front again. Until then the notice offers the form (MAR-809).
  const focused = useIsFocused();
  const [draftKey] = useState(unsaved?.key);
  const waiting = id === draftKey && !focused;
  const match = unsaved?.match ?? loadedMatch;
  const players = unsaved?.players ?? loadedPlayers;
  // The events the list below shows, for the match's combos and the celebration when one unlocks.
  const [events, setEvents] = useState<{ matchId: string; list: readonly { playerId: string; type: string }[] } | null>(null);
  const matchId = match?.id ?? id;
  const onEvents = useCallback(
    (list: readonly { playerId: string; type: string }[]) => setEvents({ matchId, list }),
    [matchId],
  );
  // The votes and ratings the cards below show, for the match's story.
  const [votes, setVotes] = useState<readonly MatchVote[]>([]);
  const [ratings, setRatings] = useState<readonly RatingEvent[] | null>(null);
  const { combos, unlocked, end: endCelebration } = useMatchCombos(
    matchId,
    events?.matchId === matchId ? events.list : null,
  );
  const [attempt, setAttempt] = useState(0);
  // Pulled down to read the match, its votes, events and Elo again.
  const [refreshing, setRefreshing] = useState(false);
  // After finishing, the re-read failed: the score shown may miss a set.
  const [scoreStale, setScoreStale] = useState(false);
  const [rereading, setRereading] = useState(false);
  // Finished on this screen, before the server stored it and the score was read again.
  const [settling, setSettling] = useState(false);
  const mounted = useMounted();
  // The group of the match last shown: if a later read finds it gone, it was deleted elsewhere.
  const shownGroup = useRef<string | null>(listGroup && isUuid(listGroup) ? listGroup : null);
  const valid = !!supabase && !!pendingPath(`/matches/${id}`);
  // Bumped by the first read after any of the group's matches changed on this device: its Elo
  // card reads the replayed ratings once, after that read (MAR-505).
  const [ratingsRevision, setRatingsRevision] = useState(0);
  const groupChanged = useRef(false);
  // Corrected on the edit screen, or found changed by someone else there: read the match again,
  // after the writes being saved, so it never brings back the match from before its finish.
  const announceToOthers = useGroupChange(match?.groupId ?? null, () => {
    void settled().then(() => {
      groupChanged.current = true;
      setAttempt((value) => value + 1);
    });
  });
  // Corrected on another device while the app was in the background: read it again on return.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setAttempt((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!unsaved || waiting) return;
    if (unsaved.state.status === "saved") router.setParams({ id: unsaved.state.matchId });
    // Saving again can't work: Home shows the result someone else recorded.
    else if (unsaved.state.status === "failed" && unsaved.state.code === "ALREADY_RECORDED") router.dismissTo("/");
    // Refused or not saved: back to the form, as it was, saying why.
    else if (unsaved.state.status === "failed")
      router.replace({ pathname: "/groups/[id]/matches/new", params: { id: unsaved.match.groupId, retry: unsaved.key } });
  }, [unsaved, waiting]);
  useEffect(() => {
    const abort = new AbortController();
    if (!supabase || !valid || saving || waiting) return;
    // Its save failed and the match was discarded, or went back to the form, while this screen was behind.
    if (id === draftKey && shownGroup.current) {
      backToMatchList(controller, id, shownGroup.current);
      return;
    }
    // No optimistic data: a valid UUID is not authorization. RLS decides access.
    readMatchDetail(id, abort.signal).then(
      (data) => {
        if (abort.signal.aborted) return;
        setRefreshing(false);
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
        if (abort.signal.aborted) return;
        setRefreshing(false);
        setStatus("failed");
      },
    );
    return () => abort.abort();
  }, [id, draftKey, valid, saving, waiting, state.session?.user.id, attempt, controller]);
  // Back to the list at once; the match stays out of the lists while it's deleted,
  // and comes back, with the notice, if the delete fails.
  const remove = (target: Match) => {
    const client = supabase;
    if (!client) return;
    void deleteInBackground(target.id, () => deleteMatch(client, target.id)).then(
      () => announceGroupChange(target.groupId),
      () => {
        announceGroupChange(target.groupId);
        reportWriteFailure();
      },
    );
    backToMatchList(controller, target.id, target.groupId);
  };
  // Shown finished at once. The screen then reads the score again, as another scorer may
  // have added a set, and Elo waits for that read (settleFinishedMatch).
  const finish = (target: Match) => {
    const client = supabase;
    if (!client) return;
    setMatch({ ...target, finishedAt: new Date().toISOString() });
    setSettling(true);
    void inBackground(() => finishMatch(client, target.id))
      .then(async (finishedAt) => {
        // As soon as it's stored, even if this screen was left meanwhile. This one reads the score itself, below.
        announceToOthers(target.groupId);
        const final = await settleFinishedMatch(target, finishedAt, (matchId) => readMatch(matchId));
        if (!mounted.current) return;
        setMatch((current) => (current?.id === final.match.id ? final.match : current));
        setScoreStale(!final.current);
      })
      .catch(() => {
        if (mounted.current) setMatch((current) => (current?.id === target.id ? { ...current, finishedAt: null } : current));
        reportWriteFailure();
      })
      .finally(() => {
        if (mounted.current) setSettling(false);
      });
  };
  // A second, explicit tap in the system dialog: one stray tap never deletes a match.
  const confirmDelete = (target: Match) =>
    Alert.alert(matchesT("detail.deleteTitle"), matchesT("detail.deleteDescription"), [
      { text: common("cancel"), style: "cancel" },
      { text: common("delete"), style: "destructive", onPress: () => remove(target) },
    ]);
  // Without a match there's no tab bar: this is the way back.
  const back = async () => {
    await controller?.dismissPending();
    router.replace("/");
  };
  const colors = useColors();
  const styles = useStyles();
  const creator = match?.createdBy && [...players.values()].find((player) => player.userId === match.createdBy);
  const date =
    match &&
    format.dateTime(new Date(match.date), {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...yearIfEarlier(match.date, TIME_ZONE),
    });
  const refresh = () => {
    // Elo too: another device may have changed the group's matches.
    groupChanged.current = true;
    setRefreshing(true);
    setAttempt((value) => value + 1);
  };
  return (
    <WithTabBar tab="home" id={match?.groupId ?? (listGroup && isUuid(listGroup) ? listGroup : undefined)}>
      {/* Always rendered: the header keeps the last options it was given, so without a match they're cleared. */}
      <MatchHeaderActions
        match={match && !saving && !isSampleGroup(match.groupId) ? match : null}
        userId={state.session?.user.id}
        onDelete={() => match && confirmDelete(match)}
      />
      <Screen
        refreshControl={
          valid && !saving ? (
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />
          ) : undefined
        }
      >
        {valid && !saving && status === "loading" && (
          <Body>{t("match.checking")}</Body>
        )}
        {(!valid || (!saving && status === "missing")) && (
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
          <View style={styles.cover}>
            {/* Cape's kicker: the short day in yellow, then who logged it; the court on the right. */}
            <View style={styles.kicker}>
              <Text style={[styles.kickerText, styles.kickerMain]}>
                <Text style={{ color: colors.sun }}>{date}</Text>
                {creator ? ` · ${matchesT("card.creator", { name: creator.name })}` : ""}
              </Text>
              {match.courtNumber ? (
                <Text style={styles.kickerText}>{t("match.court", { number: match.courtNumber })}</Text>
              ) : null}
            </View>
            <View style={styles.board}>
              <MatchScoreboard match={match} players={players} detail />
              {match.sets.length === 0 && (
                <View style={styles.boardNote}>
                  <Body>{t("match.noScore")}</Body>
                </View>
              )}
              {!scoreStale && <MatchWinner match={match} players={players} />}
              {!scoreStale && <MatchRivalryLines match={match} players={players} revision={attempt} />}
              {scoreStale && (
                <View style={styles.boardNote}>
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
                </View>
              )}
            </View>
            {match.finishedAt !== null && !scoreStale && !saving && !settling && (
              <ShareCardButton
                card="match"
                groupId={match.groupId}
                params={{ match: match.id }}
                link={{ kind: "match", groupId: match.groupId, matchId: match.id }}
              />
            )}
          </View>
        )}
        {saving && <Body muted>{record("saving")}</Body>}
        {match && match.finishedAt !== null && !scoreStale && !saving && !settling && match.createdBy === state.session?.user.id && (
          <MatchInvitePrompt key={`invite-${match.id}`} match={match} players={players} />
        )}
        {match && events?.matchId === match.id && !saving && !scoreStale && !settling && (
          <MatchStory match={match} events={events.list} votes={votes} ratingEvents={ratings} players={players} />
        )}
        {match && !saving && <MatchCombos combos={combos} players={players} />}
        {/* As on the web: the live card (or, once finished, Elo), then MVP, then the events. */}
        {match && !saving && (
          <MatchCompetition
            key={match.id}
            match={match}
            ratingsRevision={ratingsRevision}
            scoreCurrent={!scoreStale}
            settling={settling}
            onRatings={setRatings}
            onFinish={() => finish(match)}
          />
        )}
        {match && !saving && state.session && <LiveMatchChoice userId={state.session.user.id} match={match} />}
        {match && !saving && <MatchVoting match={match} players={players} revision={attempt} onVotes={setVotes} onVoted={() => announceToOthers(match.groupId)} />}
        {match && !saving && <MatchEvents match={match} players={players} revision={attempt} onEvents={onEvents} onSaved={() => announceToOthers(match.groupId)} />}
        {unlocked && (
          <ComboCelebration key={unlocked.id} combos={unlocked.combos} players={players} onDone={endCelebration} />
        )}
        {!match && !saving && (!valid || status === "missing") && <NoAccessActions onBack={() => void back()} />}
        {!match && !saving && valid && status === "failed" && <BackToAccount onPress={() => void back()} />}
      </Screen>
    </WithTabBar>
  );
}

/**
 * The header's round buttons, as the web's match page: «Marcador» while the
 * match is live (it becomes the live match and opens the scorer), «Editar»
 * and «Eliminar».
 */
function MatchHeaderActions({
  match,
  userId,
  onDelete,
}: {
  match: Match | null;
  userId: string | undefined;
  onDelete: () => void;
}) {
  const t = useTranslations("native");
  const common = useTranslations("common");
  const matchesT = useTranslations("matches");
  const live = useLiveMatch(userId);
  if (!match)
    return <Stack.Screen options={headerActions(null)} />;
  const score = () => {
    if (!userId) return;
    const open = () => {
      chooseLiveMatch(userId, { matchId: match.id, groupId: match.groupId });
      router.push("/live");
    };
    // Another match was being scored: ask first, as «Elegir como partido en directo» does.
    if (live && live.matchId !== match.id)
      Alert.alert(t("live.replaceTitle"), t("live.replaceDescription"), [
        { text: common("cancel"), style: "cancel" },
        { text: t("live.replace"), onPress: open },
      ]);
    else open();
  };
  const buttons = (
    <>
      {/* Shown once the saved live match is read, so it never replaces one unasked. */}
      {match.finishedAt === null && userId && live !== undefined && (
        <HeaderAction icon="radio" label={t("titles.scorer")} onPress={score} />
      )}
      <HeaderAction
        icon="pencil"
        label={t("match.edit")}
        onPress={() =>
          router.push({ pathname: "/groups/[id]/matches/[matchId]/edit", params: { id: match.groupId, matchId: match.id } })
        }
      />
      <HeaderAction icon="trash" label={matchesT("detail.deleteTitle")} onPress={onDelete} color={headerDanger} />
    </>
  );
  return <Stack.Screen options={headerActions(buttons)} />;
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    cover: {
      marginTop: -22,
      marginHorizontal: -16,
      paddingHorizontal: 16,
      paddingBottom: 24,
      gap: 12,
      backgroundColor: colors.court,
      borderBottomWidth: colors.headerRule,
      borderColor: colors.line,
    },
    kicker: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: theme.space.sm },
    kickerText: {
      color: "rgba(255, 255, 255, 0.9)",
      fontFamily: theme.font.semibold,
      fontSize: 11,
      letterSpacing: 0.9,
      textTransform: "uppercase",
    },
    kickerMain: { flexShrink: 1 },
    // The web's detail board: the page colour, no inner padding, its rows edge to edge.
    board: {
      overflow: "hidden",
      backgroundColor: colors.background,
      borderColor: colors.line,
      borderWidth: 3,
      borderRadius: 22,
      boxShadow: colors.shadow,
    },
    boardNote: { gap: theme.space.sm, paddingHorizontal: 16, paddingVertical: 10 },
  }),
);
