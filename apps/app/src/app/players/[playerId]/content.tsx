"use client";

import * as Sentry from "@sentry/nextjs";
import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { MobileShell } from "@/components/layout/mobile-shell";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { PageHeader } from "@/components/layout/page-header";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { PlayerTradingCard } from "@/components/players/player-trading-card";
import { PlayerCardImageLinks } from "@/components/players/player-card-image-links";
import { PlayerInviteButton } from "@/components/players/player-invite-button";
import { PlayerRivalries } from "@/components/players/player-rivalries";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pencil, Trash2, UserCheck, Unlink2, Info } from "lucide-react";
import {
  usePlayers,
  usePlayerMatches,
  usePlayerEvents,
  useGroupElo,
  invalidate,
  keys,
  matchAll,
} from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import { deletePlayer, linkPlayerToUser, unlinkPlayerFromUser } from "@/lib/supabase-mutations";
import { useAuth } from "@/components/auth/auth-provider";
import { revalidateGroupData } from "@/lib/server-actions";
import { getEventConfig } from "@padelaso/domain/events";
import { MatchEventType } from "@padelaso/domain/types";
import { calculatePlayerStats, getPartnerStats } from "@padelaso/domain/stats";
import { buildPlayerMap } from "@/lib/utils";
import { PlayerEloCard } from "@/components/elo/player-elo-card";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { useMessage } from "@/i18n/message";

const EditPlayerDialog = dynamic(() =>
  import("@/components/players/edit-player-dialog").then((m) => ({ default: m.EditPlayerDialog }))
);
const ConfirmDialog = dynamic(() =>
  import("@/components/confirm-dialog").then((m) => ({ default: m.ConfirmDialog }))
);

export function PlayerProfileContent({ playerId }: { playerId: string }) {
  const m = useMessage();
  const router = useRouter();
  const t = useTranslations("players");
  const { user } = useAuth();
  const { activeGroup } = useGroup();

  const [editOpen, setEditOpen] = useState(false);
  const [editMounted, setEditMounted] = useState(false);
  const [editKey, setEditKey] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteMounted, setDeleteMounted] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [unlinkMounted, setUnlinkMounted] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const { players: allPlayers, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const { matches: playerMatches, loaded: matchesLoaded } = usePlayerMatches(playerId);
  const { events: playerEvents, loaded: eventsLoaded } = usePlayerEvents(playerId);
  const { elo } = useGroupElo(activeGroup?.id);

  const player = allPlayers.find((p) => p.id === playerId);
  const playerMap = buildPlayerMap(allPlayers);

  // Check if current user already linked to a player
  const linkedPlayer = allPlayers.find((p) => p.userId === user?.id);
  const userAlreadyLinked = !!linkedPlayer;
  const isOwnPlayer = !!user && player?.userId === user.id;
  const canDelete = !!user && player?.createdBy === user.id;
  const canLinkSelf =
    player &&
    !player.userId &&
    !userAlreadyLinked &&
    user !== null;

  async function handleDelete() {
    setDeleteError(null);
    try {
      await deletePlayer(playerId);
    } catch {
      setDeleteError(t("profile.deleteFailed"));
      return;
    }

    if (activeGroup?.id) {
      await invalidate(
        keys.players(activeGroup.id),
        keys.matches(activeGroup.id),
        keys.allMatchEvents(activeGroup.id),
        keys.allMatchVotes(activeGroup.id),
        keys.playerMatches(playerId),
        keys.playerEvents(playerId)
      );
    }
    try {
      await revalidateGroupData();
    } catch (error) {
      console.warn("[player-delete revalidation]", error);
      Sentry.captureException(error, { tags: { operation: "player-delete-revalidation" } });
    }
    router.replace("/players");
    router.refresh();
  }

  async function handleLinkSelf() {
    if (!user) return;
    setLinkError(null);
    try {
      await linkPlayerToUser(playerId, user.id);
      invalidate(matchAll.players);
    } catch {
      setLinkError(t("profile.linkFailed"));
    }
  }

  async function handleUnlinkSelf() {
    if (!user) return;
    setLinkError(null);
    try {
      await unlinkPlayerFromUser(playerId, user.id);
      invalidate(matchAll.players);
    } catch {
      setLinkError(t("profile.unlinkFailed"));
    }
  }

  if (!player || !matchesLoaded || !eventsLoaded) {
    if (!playersLoaded || !matchesLoaded || !eventsLoaded) return (
      <MobileShell>
        <PageHeader title={player?.name ?? t("player")} back />
        <LoadingStatus />
      </MobileShell>
    );
    return (
      <MobileShell>
        <PageHeader title={t("player")} back />
        <p className="text-center py-12 text-muted-foreground">
          {t("notFound")}
        </p>
      </MobileShell>
    );
  }

  const stats = calculatePlayerStats(playerId, playerMatches);
  const partners = getPartnerStats(playerId, playerMatches);
  const topPartner = partners[0];

  const eventCounts = new Map<MatchEventType, number>();
  for (const e of playerEvents) {
    eventCounts.set(e.type, (eventCounts.get(e.type) ?? 0) + 1);
  }
  const sortedEvents = [...eventCounts.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <MobileShell>
      <PageHeader
        title={player.name}
        back
        action={
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => { setEditKey((k) => k + 1); setEditMounted(true); setEditOpen(true); }}
              aria-label={t("edit.title")}
            >
              <Pencil className="size-4" aria-hidden="true" />
            </Button>
            {canDelete && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => { setDeleteMounted(true); setDeleteOpen(true); }}
                aria-label={t("profile.deleteTitle")}
              >
                <Trash2 className="size-4 text-destructive" aria-hidden="true" />
              </Button>
            )}
          </div>
        }
      />
      <div className="max-w-lg mx-auto px-4 py-6 space-y-6">
        <PlayerTradingCard player={player} matches={playerMatches} events={playerEvents} />
        <PlayerCardImageLinks playerId={player.id} />

        {player.userId && (
          <div className="flex justify-center">
            <Badge variant="secondary" className="gap-1">
              <UserCheck className="size-3" />
              {t("profile.linked")}
            </Badge>
          </div>
        )}

        {deleteError && (
          <p className="text-sm text-destructive text-center" role="alert">
            {deleteError}
          </p>
        )}

        {/* Account linking section */}
        {user && (
          <>
            {canLinkSelf && (
              <Button
                onClick={handleLinkSelf}
                variant="outline"
                className="w-full"
              >
                <UserCheck className="size-4 mr-2" />
                {t("profile.itsMe")}
              </Button>
            )}

            {!player.userId && <PlayerInviteButton player={player} />}

            {isOwnPlayer && (
              <Button
                onClick={() => { setUnlinkMounted(true); setUnlinkOpen(true); }}
                variant="outline"
                className="w-full text-muted-foreground"
              >
                <Unlink2 className="size-4 mr-2" />
                {t("profile.unlink")}
              </Button>
            )}

            {!canLinkSelf && !isOwnPlayer && player.userId && player.userId !== user.id && (
              <p className="text-sm text-muted-foreground text-center flex items-center justify-center gap-1.5">
                <Info className="size-3.5 shrink-0" />
                {t("profile.linkedToSomeoneElse")}
              </p>
            )}

            {!canLinkSelf && !isOwnPlayer && !player.userId && userAlreadyLinked && linkedPlayer && (
              <p className="text-sm text-muted-foreground text-center flex items-center justify-center gap-1.5">
                <Info className="size-3.5 shrink-0" />
                {t("profile.alreadyLinked", { name: linkedPlayer.name })}
              </p>
            )}

            {linkError && (
              <p className="text-sm text-destructive text-center">{linkError}</p>
            )}
          </>
        )}

        {/* Win/loss stats */}
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-heading font-bold">{playerMatches.length}</p>
              <p className="text-xs text-muted-foreground">{t("profile.matches")}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-heading font-bold text-primary">{stats.wins}</p>
              <p className="text-xs text-muted-foreground">{t("profile.wins")}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-heading font-bold">{stats.losses}</p>
              <p className="text-xs text-muted-foreground">{t("profile.losses")}</p>
            </CardContent>
          </Card>
        </div>

        {elo && activeGroup && player.groupId === activeGroup.id && (
          <PlayerEloCard
            playerId={player.id}
            name={player.name}
            elo={elo}
            timeZone={activeGroup.timezone ?? DEFAULT_GROUP_TIMEZONE}
            seasonsEnabled={activeGroup.seasonsEnabled !== false}
          />
        )}

        {/* Win rate */}
        {playerMatches.length > 0 && (
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{t("profile.winRate")}</span>
              <span className="text-lg font-heading font-bold">
                {Math.round(stats.winRate * 100)}%
              </span>
            </CardContent>
          </Card>
        )}

        {/* Top partner */}
        {topPartner && (
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {t("profile.topPartner")}
              </span>
              <div className="flex items-center gap-2">
                <PlayerAvatar
                  emoji={playerMap.get(topPartner.partnerId)?.emoji ?? "❓"}
                  size="sm"
                />
                <span className="font-medium">
                  {playerMap.get(topPartner.partnerId)?.name ?? "?"}
                </span>
                <Badge variant="secondary">{t("profile.timesTogether", { count: topPartner.matches })}</Badge>
              </div>
            </CardContent>
          </Card>
        )}

        <PlayerRivalries player={player} matches={playerMatches} players={allPlayers} own={isOwnPlayer} />

        {/* Events breakdown */}
        {sortedEvents.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">
              {t("profile.events")}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {sortedEvents.map(([type, count]) => {
                const config = getEventConfig(type);
                return (
                  <Card key={type}>
                    <CardContent className="p-3 flex items-center gap-2">
                      <span className="text-xl">{config.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm truncate">{m(config.label)}</p>
                      </div>
                      <Badge variant="secondary">{count}</Badge>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {editMounted && (
        <EditPlayerDialog
          key={editKey}
          player={player}
          open={editOpen}
          onOpenChange={setEditOpen}
        />
      )}
      {canDelete && deleteMounted && (
        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={t("profile.deleteTitle")}
          description={t("profile.deleteDescription", { name: player.name })}
          onConfirm={handleDelete}
        />
      )}
      {unlinkMounted && (
        <ConfirmDialog
          open={unlinkOpen}
          onOpenChange={setUnlinkOpen}
          title={t("profile.unlinkTitle")}
          description={t("profile.unlinkDescription", { name: player.name })}
          confirmLabel={t("profile.unlinkConfirm")}
          onConfirm={handleUnlinkSelf}
        />
      )}
    </MobileShell>
  );
}
