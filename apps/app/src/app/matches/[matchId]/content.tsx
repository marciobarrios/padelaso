"use client";

import * as Sentry from "@sentry/nextjs";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useTranslations } from "next-intl";
import { MobileShell } from "@/components/layout/mobile-shell";
import { PageHeader } from "@/components/layout/page-header";
import { Scoreboard } from "@/components/match/match-card";
import { MatchGroupMismatch } from "@/components/match/match-group-mismatch";
import { Card, CardContent } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Pencil, Plus, Trash2, Radio, Flag } from "lucide-react";
import { EventFeed } from "@/components/events/event-feed";
import { useMatch, useMatches, useMatchEvents, useMatchVotes, usePlayers, useGroupElo, invalidate, keys } from "@/lib/db-hooks";
import { MatchRatingChanges } from "@/components/elo/match-rating-changes";
import { MatchRivalryLines } from "@/components/match/match-rivalry-lines";
import { useGroup } from "@/components/group/group-provider";
import { addEvent, finishLiveMatch, removeEvent, removeMatch } from "@/lib/match-writes";
import { useAuth } from "@/components/auth/auth-provider";
import { getBrowserClient } from "@/lib/supabase";
import { MatchEventType, MatchEventId } from "@padelaso/domain/types";
import { buildPlayerMap, getSetWins } from "@/lib/utils";
import { MatchVoting } from "@/components/match/match-voting";
import { MatchInvitePrompt } from "@/components/match/match-invite-prompt";
import { MatchStory } from "@/components/match/match-story";
import { MatchShareImage } from "@/components/match/match-share-image";
import { ComboCelebration, MatchCombos } from "@/components/match/match-combos";
import { getMatchCombos, getNewCombos, type MatchCombo } from "@padelaso/domain/stats";
import { isSampleGroup } from "@padelaso/domain/groups";
import { VOTE_CONFIGS } from "@padelaso/domain/events";
import { liveMatchNote } from "@padelaso/domain/elo-display";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { useMessage } from "@/i18n/message";
import { LoadingStatus } from "@/components/layout/loading-fallback";

const EditMatchDialog = dynamic(() =>
  import("@/components/match/edit-match-dialog").then((m) => ({ default: m.EditMatchDialog }))
);
const ConfirmDialog = dynamic(() =>
  import("@/components/confirm-dialog").then((m) => ({ default: m.ConfirmDialog }))
);
const AddEventSheet = dynamic(() =>
  import("@/components/events/add-event-sheet").then((m) => ({ default: m.AddEventSheet }))
);

export function MatchDetailContent({ matchId }: { matchId: string }) {
  const router = useRouter();
  const t = useTranslations("matches");
  const tScorekeeper = useTranslations("scorekeeper");
  const m = useMessage();
  const { user } = useAuth();
  const { activeGroup } = useGroup();

  const { match, loaded: matchLoaded } = useMatch(matchId, activeGroup?.id);
  const { events, loaded: eventsLoaded } = useMatchEvents(matchId);
  const votes = useMatchVotes(matchId);
  const { players, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const { elo } = useGroupElo(activeGroup?.id);
  const { matches, loaded: matchesLoaded } = useMatches(activeGroup?.id);
  const currentUserPlayerId =
    players.find((p) => p.userId === user?.id)?.id ?? null;
  const [editOpen, setEditOpen] = useState(false);
  const [editMounted, setEditMounted] = useState(false);
  const [editKey, setEditKey] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteMounted, setDeleteMounted] = useState(false);
  const [addingEvents, setAddingEvents] = useState(false);
  const [addMounted, setAddMounted] = useState(false);
  // The events on screen when the last one was added: the feed bounces in the new one.
  const [knownEvents, setKnownEvents] = useState<ReadonlySet<string> | null>(null);

  // Combos: the match's, and the ones an event just unlocked (here or on another phone), celebrated.
  const combos = useMemo(() => getMatchCombos(events), [events]);
  const comboKey = `${matchId}|${combos.map((combo) => `${combo.award.id}:${combo.playerId}`).join(",")}`;
  const [seenCombos, setSeenCombos] = useState<{ key: string; matchId: string; combos: MatchCombo[] } | null>(null);
  const [unlocked, setUnlocked] = useState<{ id: number; combos: MatchCombo[] } | null>(null);
  if (eventsLoaded && seenCombos?.key !== comboKey) {
    // The first read and another match's events are only taken in, never celebrated.
    const fresh = seenCombos?.matchId === matchId ? getNewCombos(seenCombos.combos, combos) : [];
    setSeenCombos({ key: comboKey, matchId, combos });
    if (fresh.length > 0) setUnlocked({ id: (unlocked?.id ?? 0) + 1, combos: fresh });
  }
  const endCelebration = useCallback(() => setUnlocked(null), []);

  useEffect(() => {
    const client = getBrowserClient();
    let channel: ReturnType<typeof client.channel> | null = null;

    function open() {
      if (channel) return;
      channel = client
        .channel(`match-live:${matchId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "matches", filter: `id=eq.${matchId}` },
          (payload) => {
            invalidate(keys.match(matchId));
            // Live score updates leave ratings alone; only finished matches count.
            const row = payload.new as { finished_at?: string | null };
            if (activeGroup?.id && (payload.eventType === "DELETE" || row.finished_at)) {
              invalidate(keys.groupElo(activeGroup.id), keys.groupRatings(activeGroup.id));
            }
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "match_events", filter: `match_id=eq.${matchId}` },
          () => {
            invalidate(keys.matchEvents(matchId));
            if (activeGroup?.id) {
              invalidate(keys.allMatchEvents(activeGroup.id));
            }
          }
        )
        .subscribe((status, err) => {
          if (status !== "CHANNEL_ERROR" && status !== "TIMED_OUT") return;
          console.warn("[match-live realtime]", status, err);
          Sentry.captureException(err ?? new Error("Realtime subscription failed"), {
            tags: { operation: "match-live-realtime", status },
          });
        });
    }
    function close() {
      if (!channel) return;
      channel.unsubscribe();
      channel = null;
    }

    open();
    // iOS Safari suspends websockets when the page is backgrounded. Replace
    // the channel on visibility return so we don't sit on a dead socket.
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      close();
      open();
      invalidate(keys.match(matchId));
      invalidate(keys.matchEvents(matchId));
      if (activeGroup?.id) {
        invalidate(keys.allMatchEvents(activeGroup.id));
        // Another match corrected meanwhile changes the rivalry line and the Elo card.
        invalidate(keys.matches(activeGroup.id));
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      close();
    };
  }, [matchId, activeGroup?.id]);

  function handleAddEvent(type: MatchEventType, playerId: string) {
    if (!user) return;
    setKnownEvents(new Set(events.map((event) => event.id)));
    void addEvent({ matchId, groupId: activeGroup?.id, playerId, type, userId: user.id });
  }

  function handleRemoveEvent(eventId: MatchEventId) {
    void removeEvent({ matchId, groupId: activeGroup?.id, eventId });
  }

  function handleFinish() {
    void finishLiveMatch({ matchId, groupId: activeGroup?.id });
    posthog.capture("match_finished", { match_id: matchId, group_id: activeGroup?.id, source: "match_detail" });
  }

  function handleDelete() {
    void removeMatch({ matchId, groupId: activeGroup?.id });
    posthog.capture("match_deleted", { match_id: matchId, group_id: activeGroup?.id });
    router.replace("/");
  }

  if (match && activeGroup && match.groupId !== activeGroup.id) {
    return <MatchGroupMismatch groupId={match.groupId} />;
  }

  if (match ? !playersLoaded : !matchLoaded) {
    return (
      <MobileShell>
        <PageHeader title={t("match")} back />
        <LoadingStatus />
      </MobileShell>
    );
  }

  if (!match) {
    return (
      <MobileShell>
        <PageHeader title={t("match")} back />
        <p className="text-center py-12 text-muted-foreground">
          {t("notFound")}
        </p>
      </MobileShell>
    );
  }

  const sample = isSampleGroup(activeGroup?.id);
  const playerMap = buildPlayerMap(players);
  const eventCounts = new Map<MatchEventType, number>();
  for (const event of events) eventCounts.set(event.type, (eventCounts.get(event.type) ?? 0) + 1);
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  const teamPlayers = (team: readonly string[]) =>
    team.map((id) => playerMap.get(id)).filter((player): player is NonNullable<typeof player> => !!player);
  // Winners first under «Ganan» / «Pierden»; a draw or a live match just lists both teams.
  const eventGroups =
    team1Wins === team2Wins
      ? [{ players: teamPlayers(match.team1) }, { players: teamPlayers(match.team2) }]
      : (team1Wins > team2Wins ? [match.team1, match.team2] : [match.team2, match.team1]).map((team, index) => ({
          label: index === 0 ? t("card.winners") : t("addEvent.losers"),
          players: teamPlayers(team),
        }));

  return (
    <MobileShell>
      <PageHeader
        title={t("match")}
        back
        action={!sample && (
          <div className="flex gap-1">
            <Link
              href={`/matches/${matchId}/scorekeeper`}
              prefetch={false}
              className={buttonVariants({ variant: "ghost", size: "icon" })}
              aria-label={tScorekeeper("title")}
            >
              <Radio className="size-4" />
            </Link>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => { setEditKey((k) => k + 1); setEditMounted(true); setEditOpen(true); }}
              aria-label={t("edit.title")}
            >
              <Pencil className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => { setDeleteMounted(true); setDeleteOpen(true); }}
              aria-label={t("detail.deleteTitle")}
            >
              <Trash2 className="size-4 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        )}
      />
      <div className="mx-auto max-w-lg px-4">
        <div className="score-cover pb-6">
          <Scoreboard
            match={match}
            playerMap={playerMap}
            detail
            footer={
              matchesLoaded && (
                <MatchRivalryLines
                  match={match}
                  matches={matches}
                  players={players}
                  viewerPlayerId={currentUserPlayerId}
                />
              )
            }
          />
          {match.finishedAt !== null && <MatchShareImage groupId={match.groupId} matchId={match.id} />}
        </div>
      </div>
      <div className="max-w-lg mx-auto px-4 py-6 space-y-6">
        {activeGroup && match.finishedAt !== null && match.createdBy === user?.id && (
          <MatchInvitePrompt group={activeGroup} match={match} players={[...match.team1, ...match.team2].flatMap((id) => playerMap.get(id) ?? [])} />
        )}

        {eventsLoaded && (
          <MatchStory match={match} events={events} votes={votes} ratingEvents={elo?.events} playerMap={playerMap} />
        )}

        <MatchCombos combos={combos} playerMap={playerMap} fresh={unlocked?.combos ?? []} />

        {/* Live scoring still open: it only counts for the season once finished. */}
        {match.finishedAt === null && (
          <Card>
            <CardContent className="p-4 space-y-3">
              <p className="text-sm">
                <span className="font-medium">{t("detail.live")}</span>{" "}
                <span className="text-muted-foreground">
                  {m(liveMatchNote(activeGroup?.seasonsEnabled !== false, match.sets))}
                </span>
              </p>
              <Button onClick={handleFinish} className="min-h-11 w-full">
                <Flag className="size-4 mr-1.5" />
                {t("detail.finish")}
              </Button>
            </CardContent>
          </Card>
        )}

        {elo && (
          <MatchRatingChanges
            match={match}
            events={elo.events}
            playerMap={playerMap}
            seasonsEnabled={activeGroup?.seasonsEnabled !== false}
            timeZone={activeGroup?.timezone ?? DEFAULT_GROUP_TIMEZONE}
          />
        )}

        {/* Voting */}
        <div className="space-y-4">
          {VOTE_CONFIGS.filter((config) => config.type !== "jugada_del_partido").map((config) => (
            <MatchVoting
              key={config.type}
              match={match}
              votes={votes}
              players={players}
              currentUserPlayerId={currentUserPlayerId}
              config={config}
            />
          ))}
        </div>

        {/* Events */}
        <section>
          <div className="mb-3 flex items-center justify-between gap-2 px-1">
            <h2 className="text-2xl">{t("detail.events")}</h2>
            {!sample && <button
              type="button"
              className="uppercase -mr-2 flex min-h-11 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold tracking-[.08em] text-primary hover:bg-accent"
              aria-haspopup="dialog"
              onClick={() => {
                setAddMounted(true);
                setAddingEvents(true);
              }}
            >
              <Plus className="size-3.5" strokeWidth={3} aria-hidden="true" />
              {t("detail.add")}
            </button>}
          </div>

          <EventFeed
            events={events}
            playerMap={playerMap}
            loaded={eventsLoaded}
            onRemove={sample ? undefined : handleRemoveEvent}
            known={knownEvents}
          />
          {addMounted && (
            <AddEventSheet
              open={addingEvents}
              onOpenChange={setAddingEvents}
              counts={eventCounts}
              groups={eventGroups}
              onAdd={handleAddEvent}
            />
          )}
        </section>
      </div>

      {unlocked && (
        <ComboCelebration key={unlocked.id} combos={unlocked.combos} playerMap={playerMap} onDone={endCelebration} />
      )}
      {editMounted && (
        <EditMatchDialog
          key={editKey}
          match={match}
          open={editOpen}
          onOpenChange={setEditOpen}
        />
      )}
      {deleteMounted && (
        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={t("detail.deleteTitle")}
          description={t("detail.deleteDescription")}
          onConfirm={handleDelete}
        />
      )}
    </MobileShell>
  );
}
