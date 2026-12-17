"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Player } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { PlayerLink } from "@/components/players/player-link";
import { cn } from "@/lib/utils";

/**
 * One row of a Stats ranking: rank, avatar, name, a detail line and a figure
 * on the right. The name's link stretches over the whole row to open the
 * player's profile, so a control in `badges` (the tie-break ⓘ) can sit on top
 * of it without nesting; a deleted player's row is plain text. Without `rank` there is no rank column
 * («Resultados» is a record, not a ranking).
 */
export function RankingRow({
  player,
  rank,
  badges,
  detail,
  figure,
  className,
  footer,
}: {
  /** Undefined for a player who has been deleted. */
  player: Player | undefined;
  rank?: {
    /** The visible rank, or «—» when there is none. */
    shown: ReactNode;
    /** What a screen reader says instead of `shown`. */
    spoken?: string;
    medal?: string | null;
  };
  /** Next to the name, e.g. «Tú» or the rank movement. */
  badges?: ReactNode;
  detail?: ReactNode;
  figure: ReactNode;
  /** On the card, e.g. the highlight ring. */
  className?: string;
  /** Under the row and outside its control. */
  footer?: ReactNode;
}) {
  const common = useTranslations("common");
  const grid = cn(
    "grid w-full items-center gap-x-2.5 p-3 sm:gap-x-3",
    rank ? "grid-cols-[auto_auto_minmax(0,1fr)_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]",
  );
  const content = (
    <>
      {rank && (
        <span className="flex w-7 flex-col items-center text-center sm:w-8">
          <span
            className={cn("font-heading grid size-7 place-items-center rounded-full text-lg leading-none tabular-nums [text-box:trim-both_cap_alphabetic]",
              rank.shown === 1 && "border-2 border-ink bg-sun text-ink",
              rank.shown === 2 && "border-2 border-ink bg-[#e2e4f2] text-ink",
              rank.shown === 3 && "border-2 border-ink bg-[#ffb783] text-ink")}
            aria-hidden={rank.spoken ? true : undefined}
          >
            {rank.shown}
          </span>
          {rank.spoken && !player && <span className="sr-only">{rank.spoken}</span>}
          {rank.medal && (
            <span aria-hidden="true" className="text-xs leading-none">
              {rank.medal}
            </span>
          )}
        </span>
      )}
      {player ? <PlayerAvatar emoji={player.emoji} size="sm" /> : <DeletedPlayerAvatar />}
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          {player ? (
            <PlayerLink
              player={player}
              className="static min-h-0 min-w-0 rounded-none after:absolute after:inset-0 after:rounded-[15px] after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
            >
              {rank?.spoken && <span className="sr-only">{rank.spoken}, </span>}
              <span className="truncate text-[15px] font-bold underline-offset-2 group-hover/player:underline">{player.name}</span>
            </PlayerLink>
          ) : (
            <span className="truncate text-[15px] font-bold">{common("deletedPlayer")}</span>
          )}
          {badges}
        </span>
        {detail && (
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
            {detail}
          </span>
        )}
      </span>
      <span className="ml-0.5 shrink-0 text-right">{figure}</span>
    </>
  );
  return (
    <Card className={cn("relative border-2 shadow-none", className)}>
      <CardContent className="p-0">
        <div className={grid}>{content}</div>
        {footer}
      </CardContent>
    </Card>
  );
}
