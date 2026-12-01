"use client";

import { useState } from "react";
import type { GroupElo } from "@padelaso/domain/elo";
import {
  ELO_COPY,
  calibrationBadge,
  getEloTrend,
  seasonLabel,
  shownElo,
} from "@padelaso/domain/elo-display";
import { getSeasonKey } from "@padelaso/domain/seasons";
import { playerRatingHistory } from "@padelaso/domain/elo";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { EloHelp } from "./elo-help";
import { EloTrendLine } from "./elo-trend";

type Period = "recent" | "season" | "all";

/** Player page: current Nivel Elo, calibration and rating trend (§4.11). */
export function PlayerEloCard({
  playerId,
  name,
  elo,
  timeZone,
  seasonsEnabled,
}: {
  playerId: string;
  name: string;
  elo: GroupElo;
  timeZone: string;
  seasonsEnabled: boolean;
}) {
  const [period, setPeriod] = useState<Period>("recent");
  const rating = elo.ratings.find((r) => r.playerId === playerId);
  const history = playerRatingHistory(elo.events, playerId);
  const season = getSeasonKey(new Date(), timeZone);
  const trend = getEloTrend(
    history,
    period === "recent" ? { last: 20 } : period === "season" ? { season, timeZone } : {},
  );
  const periods: { value: Period; label: string }[] = [
    { value: "recent", label: "Últimos 20" },
    ...(seasonsEnabled ? [{ value: "season" as const, label: `Temporada ${seasonLabel(season)}` }] : []),
    { value: "all", label: "Todo" },
  ];

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
            Nivel Elo
          </h2>
          <EloHelp seasonsEnabled={seasonsEnabled} />
        </div>

        {!rating ? (
          <p className="text-sm text-muted-foreground">
            Aún no tiene partidos terminados que cuenten para el nivel Elo.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-4xl font-heading font-bold tabular-nums">
                {shownElo(rating.rating)}
              </span>
              {rating.provisional && (
                <Badge variant="secondary">{calibrationBadge(rating.matches)}</Badge>
              )}
            </div>
            {rating.provisional && (
              <p className="text-xs leading-relaxed text-muted-foreground">{ELO_COPY.calibration}</p>
            )}

            <div role="group" aria-label="Periodo de la tendencia" className="flex flex-wrap gap-1.5">
              {periods.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={period === value}
                  onClick={() => setPeriod(value)}
                  className={cn(
                    "min-h-9 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    period === value
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {trend ? (
              <figure className="space-y-2">
                <EloTrendLine points={trend.points} height={64} />
                <figcaption className="text-xs text-muted-foreground">{trend.summary(name)}</figcaption>
              </figure>
            ) : (
              <p className="text-xs text-muted-foreground">Sin partidos esta temporada.</p>
            )}

            {trend && (
              <p className="flex justify-between text-sm">
                <span className="text-muted-foreground">Máximo alcanzado</span>
                <span className="font-medium tabular-nums">{shownElo(trend.highest)}</span>
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
