"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { Match, MatchEvent, Player, PlayerId } from "@padelaso/domain/types";
import type { TimeRange } from "@padelaso/domain/stats";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PlayerTradingCard, type CurrentSeasonStandings } from "./player-trading-card";
import { PlayerCardImageLinks } from "./player-card-image-links";

const PlayerCardContext = createContext<((id: PlayerId) => void) | null>(null);

export function PlayerCardDialog({
  players,
  matches,
  events,
  period,
  range = "all",
  since = null,
  season,
  children,
}: {
  players: Player[];
  matches: Match[];
  events: MatchEvent[];
  period: string;
  /** The period `matches` and `events` cover, for the cromo's image. */
  range?: TimeRange;
  /** When `range` began (ms), as the page computed it. */
  since?: number | null;
  /** «Esta temporada» on the card; null or absent when seasons are disabled. */
  season?: CurrentSeasonStandings | null;
  children: ReactNode;
}) {
  const t = useTranslations("players.card");
  const [playerId, setPlayerId] = useState<PlayerId | null>(null);
  const player = players.find((candidate) => candidate.id === playerId);

  return (
    <Dialog
      onOpenChange={(open, details) => {
        // Escape in the share sheet on top closes only that sheet, which marks the key as handled.
        if (!open && details.reason === "escape-key" && details.event.defaultPrevented) details.cancel();
      }}
    >
      <PlayerCardContext.Provider value={setPlayerId}>
        {children}
      </PlayerCardContext.Provider>
      {player && (
        <DialogContent className="gap-4 p-4 pt-14 motion-reduce:animate-none">
          <DialogTitle className="sr-only">{t("label", { name: player.name })}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("description", { name: player.name, period })}
          </DialogDescription>
          <PlayerTradingCard player={player} matches={matches} events={events} period={period} season={season} />
          <PlayerCardImageLinks playerId={player.id} range={range} since={since} />
          <Link className={cn(buttonVariants({ variant: "outline" }))} href={`/players/${player.id}`}>
            {t("fullProfile")}
          </Link>
        </DialogContent>
      )}
    </Dialog>
  );
}

export function PlayerCardTrigger({
  player,
  place,
  children,
  className,
}: {
  player: Player;
  /** Said before «Ver cromo de …», e.g. the player's place in a ranking. */
  place?: string;
  children: ReactNode;
  className?: string;
}) {
  const t = useTranslations("players.card");
  const selectPlayer = useContext(PlayerCardContext);
  if (!selectPlayer) throw new Error("PlayerCardTrigger requires PlayerCardDialog");

  return (
    <DialogTrigger
      aria-label={place ? t("openAt", { place, name: player.name }) : t("open", { name: player.name })}
      onClick={() => selectPlayer(player.id)}
      className={cn(
        "flex min-h-11 min-w-0 items-center gap-2 rounded-md text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {children}
    </DialogTrigger>
  );
}
