"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useFormatter, useTranslations } from "next-intl";
import { MobileShell } from "@/components/layout/mobile-shell";
import { PageHeader } from "@/components/layout/page-header";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { MatchGroupMismatch } from "@/components/match/match-group-mismatch";
import { Card, CardContent } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Pencil, Plus, Trash2, Radio, Flag } from "lucide-react";
import { EventFeed } from "@/components/events/event-feed";
import { useMatch, useMatches, useMatchEvents, useMatchVotes, usePlayers, useGroupElo, invalidate, keys } from "@/lib/db-hooks";
import { MatchRatingChanges } from "@/components/elo/match-rating-changes";
import { MatchRivalryLines } from "@/components/match/match-rivalry-lines";
import { useGroup } from "@/components/group/group-provider";
import { addMatchEvent, removeMatchEvent, deleteMatch, finishMatch } from "@/lib/supabase-mutations";
import { revalidateGroupData } from "@/lib/server-actions";
import { useAuth } from "@/components/auth/auth-provider";
import { getBrowserClient } from "@/lib/supabase";
import { MatchEventType, MatchEventId } from "@padelaso/domain/types";
import { buildPlayerMap, getSetWins } from "@/lib/utils";
import { MatchVoting } from "@/components/match/match-voting";
import { MatchShareImage } from "@/components/match/match-share-image";
import { VOTE_CONFIGS } from "@padelaso/domain/events";
import { liveMatchNote } from "@padelaso/domain/elo-display";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { matchDay } from "@/i18n/config";
import { getMatchTeamLabel, getMatchTeamSlots } from "@padelaso/domain/matches";
import { useMessage } from "@/i18n/message";
import { MatchDetailSkeleton } from "@/components/match/match-detail-skeleton";

const EditMatchDialog = dynamic(() =>
  import("@/components/match/edit-match-dialog").then((m) => ({ default: m.EditMatchDialog }))
);
const ConfirmDialog = dynamic(() =>
  import("@/components/confirm-dialog").then((m) => ({ default: m.ConfirmDialog }))
);
const EventGrid = dynamic(() =>
  import("@/components/events/event-grid").then((m) => ({ default: m.EventGrid }))
);
const PlayerEventPicker = dynamic(() =>
  import("@/components/events/player-event-picker").then((m) => ({ default: m.PlayerEventPicker }))
);

export function MatchDetailContent({ matchId }: { matchId: string }) {
  const router = useRouter();
  const format = useFormatter();
  const t = useTranslations("matches");
  const tScorekeeper = useTranslations("scorekeeper");
  const common = useTranslations("common");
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
  const [finishing, setFinishing] = useState(false);
  const [pickerEventType, setPickerEventType] = useState<MatchEventType | null>(null);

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
              invalidate(keys.groupElo(activeGroup.id));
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

  async function handleAddEvent(playerId: string) {
    if (!pickerEventType || !user) return;
    await addMatchEvent(matchId, playerId, pickerEventType, user.id);
    invalidate(keys.matchEvents(matchId));
    if (activeGroup?.id) invalidate(keys.allMatchEvents(activeGroup.id));
    setPickerEventType(null);
  }

  async function handleRemoveEvent(eventId: MatchEventId) {
    await removeMatchEvent(eventId);
    invalidate(keys.matchEvents(matchId));
    if (activeGroup?.id) invalidate(keys.allMatchEvents(activeGroup.id));
  }

  async function handleFinish() {
    setFinishing(true);
    try {
      await finishMatch(matchId);
      posthog.capture("match_finished", { match_id: matchId, group_id: activeGroup?.id, source: "match_detail" });
      invalidate(keys.match(matchId));
      if (activeGroup?.id) invalidate(keys.matches(activeGroup.id));
    } finally {
      setFinishing(false);
    }
  }

  async function handleDelete() {
    await deleteMatch(matchId);
    posthog.capture("match_deleted", { match_id: matchId, group_id: activeGroup?.id });
    invalidate(keys.match(matchId));
    if (activeGroup?.id) invalidate(keys.matches(activeGroup.id));
    await revalidateGroupData();
    router.replace("/");
  }

  if (!match) {
    if (!matchLoaded) return <MatchDetailSkeleton />;
    return (
      <MobileShell>
        <PageHeader title={t("match")} back />
        <p className="text-center py-12 text-muted-foreground">
          {t("notFound")}
        </p>
      </MobileShell>
    );
  }

  if (activeGroup && match.groupId !== activeGroup.id) {
    return <MatchGroupMismatch groupId={match.groupId} />;
  }

  if (!playersLoaded) return <MatchDetailSkeleton />;

  const playerMap = buildPlayerMap(players);
  const team1Slots = getMatchTeamSlots(match.team1, playerMap);
  const team2Slots = getMatchTeamSlots(match.team2, playerMap);
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  const teamNames = (slots: typeof team1Slots) =>
    slots
      .map(({ player }) => player?.name ?? t("detail.deletedPlayer"))
      .reduce((first, second) => t("detail.pair", { first, second }));

  return (
    <MobileShell>
      <PageHeader
        title={format.dateTime(new Date(match.date), matchDay)}
        back
        action={
          <div className="flex gap-1">
            <Link
              href={`/matches/${matchId}/scorekeeper`}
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
        }
      />
      <div className="max-w-lg mx-auto px-4 py-6 space-y-6">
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
              <Button onClick={handleFinish} disabled={finishing} className="min-h-11 w-full">
                <Flag className="size-4 mr-1.5" />
                {t("detail.finish")}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Score */}
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              {/* Team 1 */}
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  {team1Slots.map(({ id, player }, i) =>
                    player ? (
                      <PlayerAvatar
                        key={id ?? i}
                        emoji={player.emoji}
                        name={player.name}
                        size="md"
                      />
                    ) : (
                      <DeletedPlayerAvatar
                        key={id ?? `deleted-${i}`}
                        size="md"
                      />
                    ),
                  )}
                </div>
                <div className="text-sm">
                  {getMatchTeamLabel(team1Slots, common("deletedPlayer"))}
                </div>
              </div>

              {/* Score */}
              <div className="px-4 text-center">
                {match.sets.map((set, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 text-2xl font-heading font-bold tabular-nums"
                  >
                    <span
                      className={
                        set.team1Score > set.team2Score
                          ? "text-primary"
                          : "text-muted-foreground"
                      }
                    >
                      {set.team1Score}
                    </span>
                    <span className="text-muted-foreground text-base">-</span>
                    <span
                      className={
                        set.team2Score > set.team1Score
                          ? "text-primary"
                          : "text-muted-foreground"
                      }
                    >
                      {set.team2Score}
                    </span>
                  </div>
                ))}
              </div>

              {/* Team 2 */}
              <div className="flex-1 space-y-2 items-end text-right">
                <div className="flex items-center gap-2 justify-end">
                  {team2Slots.map(({ id, player }, i) =>
                    player ? (
                      <PlayerAvatar
                        key={id ?? i}
                        emoji={player.emoji}
                        name={player.name}
                        size="md"
                      />
                    ) : (
                      <DeletedPlayerAvatar
                        key={id ?? `deleted-${i}`}
                        size="md"
                      />
                    ),
                  )}
                </div>
                <div className="text-sm">
                  {getMatchTeamLabel(team2Slots, common("deletedPlayer"))}
                </div>
              </div>
            </div>

            {/* Winner badge */}
            {team1Wins !== team2Wins && (
              <div className="text-center mt-4">
                <span className="text-sm text-primary font-medium">
                  🏆{" "}
                  {teamNames(team1Wins > team2Wins ? team1Slots : team2Slots)}
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        {matchesLoaded && (
          <MatchRivalryLines
            match={match}
            matches={matches}
            players={players}
            viewerPlayerId={currentUserPlayerId}
          />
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

        {match.finishedAt !== null && <MatchShareImage groupId={match.groupId} matchId={match.id} />}

        {/* Events */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
              <span className="mr-1">📋</span> {t("detail.events")}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddingEvents(!addingEvents)}
            >
              {addingEvents ? (
                t("detail.done")
              ) : (
                <>
                  <Plus className="size-4 mr-1" />
                  {t("detail.add")}
                </>
              )}
            </Button>
          </div>

          {addingEvents && (
            <div className="mb-4">
              <EventGrid
                counts={new Map(
                  events.reduce((acc, e) => {
                    acc.set(e.type, (acc.get(e.type) ?? 0) + 1);
                    return acc;
                  }, new Map<MatchEventType, number>())
                )}
                onSelect={(type) => setPickerEventType(type)}
              />
              <PlayerEventPicker
                open={pickerEventType !== null}
                onClose={() => setPickerEventType(null)}
                eventType={pickerEventType}
                players={[...match.team1, ...match.team2]
                  .map((id) => playerMap.get(id))
                  .filter(Boolean) as typeof players}
                onSelect={handleAddEvent}
              />
            </div>
          )}

          <EventFeed
            events={events}
            playerMap={playerMap}
            loaded={eventsLoaded}
            onRemove={handleRemoveEvent}
          />
        </div>
      </div>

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
