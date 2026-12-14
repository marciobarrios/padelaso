"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Player } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { PlayerCardTrigger } from "@/components/players/player-card-dialog";
import { cn } from "@/lib/utils";

/**
 * One row of a Stats ranking: rank, avatar, name, a detail line and a figure
 * on the right. The whole row is one control that opens the player card; a
 * deleted player's row is plain text. Without `rank` there is no rank column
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
            className={cn("font-heading grid size-7 place-items-center rounded-full text-lg tabular-nums",
              rank.shown === 1 && "border-2 border-ink bg-sun text-ink",
              rank.shown === 2 && "border-2 border-ink bg-[#e2e4f2] text-ink",
              rank.shown === 3 && "border-2 border-ink bg-[#ffb783] text-ink")}
            aria-hidden={rank.spoken ? true : undefined}
          >
            {rank.shown}
          </span>
          {rank.spoken && <span className="sr-only">{rank.spoken}</span>}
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
          <span className="truncate text-[15px] font-bold">{player?.name ?? common("deletedPlayer")}</span>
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
    <Card className={cn("border-2 shadow-none", className)}>
      <CardContent className="p-0">
        {player ? (
          <PlayerCardTrigger player={player} place={rank?.spoken} className={grid}>
            {content}
          </PlayerCardTrigger>
        ) : (
          <div className={grid}>{content}</div>
        )}
        {footer}
      </CardContent>
    </Card>
  );
}
