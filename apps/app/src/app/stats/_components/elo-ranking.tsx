"use client";

import { useMemo } from "react";
import type { GroupElo, PlayerRating, RatingEvent } from "@padelaso/domain/elo";
import { calibrationBadge, getEloTrend, shownElo } from "@padelaso/domain/elo-display";
import type { Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { PlayerCardTrigger } from "@/components/players/player-card-dialog";
import { EloChange } from "@/components/elo/elo-change";
import { EloHelp } from "@/components/elo/elo-help";
import { EloTrendLine } from "@/components/elo/elo-trend";
import { cn } from "@/lib/utils";

/**
 * «Nivel Elo» on Stats → General (plans/seasons-elo-ux.md §4.10). Always the
 * full history: the time-range filter does not apply; the player filter only
 * highlights that player's row.
 */
export function EloRanking({
  elo,
  playerMap,
  selectedPlayer,
  seasonsEnabled,
}: {
  elo: GroupElo;
  playerMap: Map<PlayerId, Player>;
  selectedPlayer: PlayerId | null;
  seasonsEnabled: boolean;
}) {
  const histories = useMemo(() => {
    const byPlayer = new Map<PlayerId, RatingEvent[]>();
    for (const event of elo.events) {
      const list = byPlayer.get(event.playerId);
      if (list) list.push(event);
      else byPlayer.set(event.playerId, [event]);
    }
    return byPlayer;
  }, [elo.events]);

  const rated = elo.ratings.filter((rating) => playerMap.has(rating.playerId));
  const established = rated.filter((rating) => !rating.provisional);
  const calibrating = rated.filter((rating) => rating.provisional);

  const row = (rating: PlayerRating, rank: number | null) => {
    const player = playerMap.get(rating.playerId)!;
    const history = histories.get(rating.playerId) ?? [];
    const trend = getEloTrend(history, { last: 10 });
    const last = history.at(-1);
    const selected = rating.playerId === selectedPlayer;
    return (
      <Card key={rating.playerId} className={cn(selected && "ring-2 ring-primary")}>
        <CardContent className="p-0">
          <PlayerCardTrigger
            player={player}
            className="grid w-full grid-cols-[auto_auto_minmax(0,1fr)_auto] gap-x-2.5 p-3 sm:gap-x-3"
          >
            <span className="w-5 text-center text-lg font-heading font-bold text-muted-foreground sm:w-6">
              {rank ?? "—"}
            </span>
            <PlayerAvatar emoji={player.emoji} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{player.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {rating.provisional
                  ? calibrationBadge(rating.matches)
                  : `${rating.matches} partidos`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {trend && <EloTrendLine points={trend.points} height={20} className="w-12" />}
              <div className="text-right">
                <p className="text-base font-semibold tabular-nums">{shownElo(rating.rating)}</p>
                {last && (
                  <p className="text-xs">
                    <EloChange change={shownElo(last.ratingAfter) - shownElo(last.ratingBefore)} />
                  </p>
                )}
              </div>
            </div>
          </PlayerCardTrigger>
        </CardContent>
      </Card>
    );
  };

  return (
    <section aria-labelledby="elo-ranking-title">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2
          id="elo-ranking-title"
          className="text-sm font-medium uppercase tracking-wider text-muted-foreground"
        >
          Nivel Elo
        </h2>
        <EloHelp seasonsEnabled={seasonsEnabled} />
      </div>
      <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
        Estima cómo juegas. No se reinicia. Cuenta todo el historial; la cifra
        pequeña es la variación del último partido.
      </p>
      {rated.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Aún no hay partidos terminados que cuenten para el nivel Elo.
        </p>
      ) : (
        <div className="space-y-2">
          {established.map((rating, i) => row(rating, i + 1))}
          {calibrating.length > 0 && (
            <>
              <h3 className="pt-3 text-xs font-medium text-muted-foreground">
                Nivel en calibración
              </h3>
              {calibrating.map((rating) => row(rating, null))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
