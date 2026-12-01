"use client";

import { useMemo, useState } from "react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  const history = useMemo(() => playerRatingHistory(elo.events, playerId), [elo.events, playerId]);
  const season = getSeasonKey(new Date(), timeZone);
  const trend = useMemo(
    () => getEloTrend(history, period === "recent" ? { last: 20 } : period === "season" ? { season, timeZone } : {}),
    [history, period, season, timeZone],
  );
  const highest = useMemo(() => Math.max(...history.map((event) => event.ratingAfter)), [history]);
  const periods: { value: Period; label: string }[] = [
    { value: "recent", label: "Últimos 20" },
    ...(seasonsEnabled ? [{ value: "season" as const, label: seasonLabel(season) }] : []),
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

            <Tabs value={period} onValueChange={(next) => setPeriod(next as Period)} className="gap-3">
              <TabsList className="w-full" aria-label="Periodo de la tendencia">
                {periods.map(({ value, label }) => (
                  <TabsTrigger key={value} value={value}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {periods.map(({ value }) => (
                <TabsContent key={value} value={value}>
                  {value !== period ? null : trend ? (
                    <figure className="space-y-2">
                      <EloTrendLine points={trend.points} height={64} />
                      <figcaption className="text-xs text-muted-foreground">{trend.summary(name)}</figcaption>
                    </figure>
                  ) : (
                    <p className="text-xs text-muted-foreground">Sin partidos esta temporada.</p>
                  )}
                </TabsContent>
              ))}
            </Tabs>

            <p className="flex justify-between text-sm">
              <span className="text-muted-foreground">Máximo alcanzado</span>
              <span className="font-medium tabular-nums">{shownElo(highest)}</span>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
