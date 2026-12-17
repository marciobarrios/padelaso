import type { ReactNode } from "react";
import type { Player } from "@padelaso/domain/types";
import { DetailLink } from "@/components/layout/detail-link";
import { cn } from "@/lib/utils";

/**
 * A player's avatar and name that open their profile. Like the player table on
 * a match, hovering underlines the name (`group-hover/player:underline`), with
 * no background that would clash with the card around it.
 */
export function PlayerLink({ player, children, className }: { player: Player; children: ReactNode; className?: string }) {
  return (
    <DetailLink
      href={`/players/${player.id}`}
      className={cn(
        "group/player flex min-h-11 min-w-0 items-center gap-2 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {children}
    </DetailLink>
  );
}
