"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { GroupElo } from "@padelaso/domain/elo";
import {
  calibrationBadge,
  eloTrendPeriods,
  getEloTrend,
  highestElo,
  shownElo,
  type EloTrendPeriod,
} from "@padelaso/domain/elo-display";
import { getSeasonKey } from "@padelaso/domain/seasons";
import { playerRatingHistory } from "@padelaso/domain/elo";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EloHelp } from "./elo-help";
import { EloTrendLine } from "./elo-trend";
import { useMessage } from "@/i18n/message";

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
  const t = useTranslations("elo");
  const m = useMessage();
  const [period, setPeriod] = useState<EloTrendPeriod>("recent");
  const rating = elo.ratings.find((r) => r.playerId === playerId);
  const history = useMemo(() => playerRatingHistory(elo.events, playerId), [elo.events, playerId]);
  const season = getSeasonKey(new Date(), timeZone);
  const periods = useMemo(() => eloTrendPeriods({ seasonsEnabled, season, timeZone }), [seasonsEnabled, season, timeZone]);
  // A period that went away (seasons turned off) falls back to the first one.
  const selected = periods.find(({ value }) => value === period) ?? periods[0];
  const trend = useMemo(() => getEloTrend(history, selected.window), [history, selected]);
  const highest = useMemo(() => highestElo(history), [history]);

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            {t("title")}
          </h2>
          <EloHelp seasonsEnabled={seasonsEnabled} />
        </div>

        {!rating ? (
          <p className="text-sm text-muted-foreground">{t("noPlayerRating")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-4xl font-heading font-bold tabular-nums">
                {shownElo(rating.rating)}
              </span>
              {rating.provisional && (
                <Badge variant="secondary">{m(calibrationBadge(rating.matches))}</Badge>
              )}
            </div>
            {rating.provisional && (
              <p className="text-xs leading-relaxed text-muted-foreground">{t("calibration")}</p>
            )}

            <Tabs value={selected.value} onValueChange={(next) => setPeriod(next as EloTrendPeriod)} className="gap-3">
              <TabsList className="w-full" aria-label={t("trendPeriod")}>
                {periods.map(({ value, label }) => (
                  <TabsTrigger key={value} value={value}>
                    {m(label)}
                  </TabsTrigger>
                ))}
              </TabsList>
              {periods.map(({ value }) => (
                <TabsContent key={value} value={value}>
                  {value !== selected.value ? null : trend ? (
                    <figure className="space-y-2">
                      <EloTrendLine points={trend.points} height={64} />
                      <figcaption className="text-xs text-muted-foreground">{m(trend.summary(name))}</figcaption>
                    </figure>
                  ) : (
                    <p className="text-xs text-muted-foreground">{t("noSeasonMatches")}</p>
                  )}
                </TabsContent>
              ))}
            </Tabs>

            <p className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t("highest")}</span>
              <span className="font-medium tabular-nums">{highest !== null && shownElo(highest)}</span>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
