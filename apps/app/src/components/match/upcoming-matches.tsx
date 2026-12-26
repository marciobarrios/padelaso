"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check, Hourglass, Pencil } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import type { Group, Player, PlayerId, ScheduledMatch } from "@padelaso/domain/types";
import { useAuth } from "@/components/auth/auth-provider";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { matchDay } from "@/i18n/config";
import { invalidate, keys, useGroupMembers, useUpcomingMatches } from "@/lib/db-hooks";
import { cancelUpcomingMatch, setSignUp } from "@/lib/match-writes";
import { buildPlayerMap, cn, recordResultPath, whoAreYouPath } from "@/lib/utils";
import { useHasStarted, useViewerTimeZone } from "@/lib/viewer-clock";
import { ScheduleMatchDialog } from "./schedule-match-dialog";

/**
 * Inicio's scheduled matches: who's coming, signing up, and proposing the next
 * one (MAR-796). Once a match starts, its card asks for the result (MAR-797).
 */
export function UpcomingMatches({ group, players }: { group: Group; players: Player[] }) {
  const t = useTranslations("matches.upcoming");
  const { user } = useAuth();
  const upcoming = useUpcomingMatches(group.id);
  const [proposing, setProposing] = useState(false);
  const timeZone = useViewerTimeZone(group.timezone ?? DEFAULT_GROUP_TIMEZONE);
  // Only someone else's match needs the viewer's role.
  const members = useGroupMembers(upcoming?.some((match) => match.createdBy !== user?.id) ? group.id : undefined);
  const isAdmin = members.some((member) => member.userId === user?.id && member.role === "admin");
  const playerMap = buildPlayerMap(players);
  const myPlayerId = user ? players.find((player) => player.userId === user.id)?.id : undefined;

  // Someone who joined after the players were read can sign up: read them again.
  const unknown = (upcoming ?? []).flatMap((match) => [...match.players, ...match.waiting]).filter((id) => !playerMap.has(id)).join();
  useEffect(() => {
    if (unknown) void invalidate(keys.players(group.id));
  }, [unknown, group.id]);

  if (!upcoming) return null;

  return (
    <section className="mb-8">
      {upcoming.length > 0 && <h2 className="mb-3 px-1 text-2xl">{t("title")}</h2>}
      <div className="space-y-4">
        {upcoming.map((match) => (
          <UpcomingMatchCard
            key={match.id}
            match={match}
            playerMap={playerMap}
            myPlayerId={myPlayerId}
            canManage={isAdmin || (!!user && match.createdBy === user.id)}
            timeZone={timeZone}
          />
        ))}
        <Button variant="outline" className="w-full" onClick={() => setProposing(true)}>
          <CalendarPlus aria-hidden="true" />
          {t("propose")}
        </Button>
      </div>
      <ScheduleMatchDialog groupId={group.id} open={proposing} onOpenChange={setProposing} />
    </section>
  );
}

function UpcomingMatchCard({
  match,
  playerMap,
  myPlayerId,
  canManage,
  timeZone,
}: {
  match: ScheduledMatch;
  playerMap: Map<PlayerId, Player>;
  myPlayerId: PlayerId | undefined;
  canManage: boolean;
  timeZone: string;
}) {
  const t = useTranslations("matches.upcoming");
  const card = useTranslations("matches.card");
  const format = useFormatter();
  const router = useRouter();
  const [dialog, setDialog] = useState<"edit" | "cancel" | null>(null);

  const hasStarted = useHasStarted(match.startsAt);
  const startsAt = new Date(match.startsAt);
  const day = format.dateTime(startsAt, { ...matchDay, timeZone });
  const where = [match.place, match.courtNumber && card("court", { number: match.courtNumber })].filter(Boolean).join(" · ");
  const isIn = !!myPlayerId && match.players.includes(myPlayerId);
  const waitingPlace = myPlayerId ? match.waiting.indexOf(myPlayerId) + 1 : 0;

  function signUp() {
    if (!myPlayerId) router.push(whoAreYouPath(match.groupId, match.id));
    else void setSignUp({ scheduledMatchId: match.id, groupId: match.groupId, playerId: myPlayerId, signedUp: true });
  }

  function dropOut() {
    if (myPlayerId) void setSignUp({ scheduledMatchId: match.id, groupId: match.groupId, playerId: myPlayerId, signedUp: false });
  }

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-heading text-[20px] leading-tight font-extrabold first-letter:uppercase">{day}</h3>
            {where && <p className="mt-0.5 break-words text-sm text-muted-foreground">{where}</p>}
          </div>
          <time
            dateTime={match.startsAt}
            className="shrink-0 rounded-full bg-sun px-2.5 py-1 font-mono text-sm font-semibold text-ink tabular-nums"
          >
            {format.dateTime(startsAt, { hour: "numeric", minute: "2-digit", timeZone })}
          </time>
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              className="-my-2 -mr-2"
              aria-label={t("editMatch", { day })}
              onClick={() => setDialog("edit")}
            >
              <Pencil aria-hidden="true" />
            </Button>
          )}
        </div>

        <PlayerRow ids={match.players} playerMap={playerMap} label={t("playing")} />
        {hasStarted ? (
          <Link href={recordResultPath(match.id)} prefetch={false} className={cn(buttonVariants(), "w-full")}>
            {t("recordResult")}
          </Link>
        ) : (
          <>
            <p className="text-sm font-semibold">
              {match.spotsLeft > 0 ? t("spotsLeft", { count: match.spotsLeft }) : t("full")}
            </p>
            {match.waiting.length > 0 && (
              <div className="space-y-2 border-t-2 border-dashed pt-3">
                <p className="text-sm text-muted-foreground">{t("waiting")}</p>
                <PlayerRow ids={match.waiting} playerMap={playerMap} label={t("waiting")} />
              </div>
            )}

            {isIn || waitingPlace > 0 ? (
              <div className="flex items-center justify-between gap-2">
                <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                  {isIn ? <Check aria-hidden="true" className="size-4 shrink-0" /> : <Hourglass aria-hidden="true" className="size-4 shrink-0" />}
                  {isIn ? t("youAreIn") : t("youAreWaiting", { place: waitingPlace })}
                </p>
                <Button variant="outline" size="sm" className="min-h-11" onClick={dropOut}>
                  {isIn ? t("dropOut") : t("leaveWaiting")}
                </Button>
              </div>
            ) : (
              <Button className="w-full" onClick={signUp}>
                {match.spotsLeft > 0 ? t("signUp") : t("joinWaiting")}
              </Button>
            )}
          </>
        )}
      </CardContent>
      {canManage && (
        <>
          <ScheduleMatchDialog
            groupId={match.groupId}
            match={match}
            open={dialog === "edit"}
            onOpenChange={(open) => setDialog(open ? "edit" : null)}
            onCancelMatch={() => setDialog("cancel")}
          />
          <ConfirmDialog
            open={dialog === "cancel"}
            onOpenChange={(open) => setDialog(open ? "cancel" : null)}
            title={t("cancel.title")}
            description={t("cancel.description")}
            confirmLabel={t("cancel.title")}
            cancelLabel={t("cancel.keep")}
            onConfirm={() => void cancelUpcomingMatch({ scheduledMatchId: match.id, groupId: match.groupId })}
          />
        </>
      )}
    </Card>
  );
}

function PlayerRow({ ids, playerMap, label }: { ids: PlayerId[]; playerMap: Map<PlayerId, Player>; label: string }) {
  if (ids.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-x-3 gap-y-2">
      {ids.map((id) => {
        const player = playerMap.get(id);
        return (
          player && (
            <li key={id} className="flex min-w-0 max-w-full items-center gap-1.5">
              <PlayerAvatar emoji={player.emoji} size="sm" />
              <span className="min-w-0 truncate font-medium">{player.name}</span>
            </li>
          )
        );
      })}
    </ul>
  );
}
