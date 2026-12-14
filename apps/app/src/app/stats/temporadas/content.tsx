"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { SeasonSnapshot } from "@padelaso/data/queries";
import { ordinal, seasonShortName } from "@padelaso/domain/season-copy";
import {
  AWARD_LABEL,
  buildHallOfFame,
  championLine,
  joinNamesSorted,
  latestVersions,
  seasonLinkPath,
  seasonPodium,
} from "@padelaso/domain/season-recap";
import { SEASON_AWARD_TYPES } from "@padelaso/domain/season-awards";
import { seasonLabel } from "@padelaso/domain/elo-display";
import { Ball } from "@/components/layout/ball";
import { PageHeader } from "@/components/layout/page-header";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useGroup } from "@/components/group/group-provider";
import { useCompetition, usePlayers } from "@/lib/db-hooks";
import { useMessage } from "@/i18n/message";

/**
 * «Campeones y salón de la fama» (MAR-236 §4.8): trophy counts per player and
 * every closed season's champions, by year, from the finalized snapshots
 * (MAR-240). Only what people won; never a «worst» list.
 */
export function SeasonHistoryContent() {
  const t = useTranslations("seasons.history");
  const seasonsCopy = useTranslations("seasons");
  const tCommon = useTranslations("common");
  const m = useMessage();
  const { activeGroup } = useGroup();
  const { players, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const { competition, error, retry } = useCompetition(activeGroup?.id);
  const playerMap = new Map(players.map((player) => [player.id, player]));
  const nameOf = (playerId: string) => playerMap.get(playerId)?.name ?? tCommon("deletedPlayer");

  let body: React.ReactNode;
  if (error && !competition) {
    body = (
      <div role="alert" className="space-y-2 rounded-2xl border border-border p-4 text-sm">
        <p>{t("loadError")}</p>
        <Button variant="outline" onClick={retry}>{tCommon("retry")}</Button>
      </div>
    );
  } else if (!competition || !playersLoaded) {
    body = (
      <div className="space-y-2" aria-busy="true" aria-label={t("loading")}>
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}
      </div>
    );
  } else if (!competition.seasons.seasonsEnabled) {
    body = <p className="rounded-2xl bg-muted/40 p-4 text-sm">{seasonsCopy("disabledNotice")}</p>;
  } else {
    // A quarter nobody played has nothing to show, and Stats can't open it.
    const seasons = latestVersions(competition.snapshots).filter((s) => s.standings.standings.length > 0);
    const current = competition.seasons.seasons.find((season) => season.status === "active");
    body = seasons.length === 0 ? (
      <p className="space-y-4 py-12 text-center text-muted-foreground"><Ball size={56} />
        {t("noneClosed")}
        {current && <> {t("firstChampion", { season: m(seasonShortName(current)) })}</>}
      </p>
    ) : (
      <>
        <HallOfFame seasons={seasons} nameOf={nameOf} playerMap={playerMap} />
        <ChampionsBySeason groupId={competition.groupId} seasons={seasons} nameOf={nameOf} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("title")} backHref="/stats" />
      <div className="mx-auto max-w-lg space-y-6 px-4 py-6">{body}</div>
    </>
  );
}

function HallOfFame({
  seasons,
  nameOf,
  playerMap,
}: {
  seasons: SeasonSnapshot[];
  nameOf: (playerId: string) => string;
  playerMap: Map<string, { emoji: string }>;
}) {
  const t = useTranslations("seasons");
  const awardsCopy = useTranslations("awards");
  const m = useMessage();
  const entries = buildHallOfFame(seasons, nameOf, useLocale());
  return (
    <section aria-labelledby="hall-of-fame-title" className="space-y-3">
      <div>
        <h2 id="hall-of-fame-title" className="font-heading text-lg font-bold">{awardsCopy("hallOfFame")}</h2>
        <p className="text-xs text-muted-foreground">
          {t("history.closedSeasons", { count: seasons.length })}
        </p>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-2xl bg-muted/40 p-4 text-sm">{awardsCopy("noTrophiesYet")}</p>
      ) : (
        <ul className="space-y-2">
          {entries.map((entry) => {
            const player = playerMap.get(entry.playerId);
            return (
              <li key={entry.playerId}>
                <Card>
                  <CardContent className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 p-3">
                    {player ? <PlayerAvatar emoji={player.emoji} size="sm" /> : <DeletedPlayerAvatar />}
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        <span className="truncate font-medium">{nameOf(entry.playerId)}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {entry.titles > 0 && (
                            <>
                              <span aria-hidden="true">🏆 </span>
                              {t("history.titles", { count: entry.titles })} ·{" "}
                            </>
                          )}
                          {t("history.trophies", { count: entry.trophies })}
                        </span>
                      </p>
                      <ul className="mt-1 flex flex-wrap gap-1" aria-label={t("history.playerTrophies", { name: nameOf(entry.playerId) })}>
                        {SEASON_AWARD_TYPES.filter((type) => entry.counts[type]).map((type) => (
                          <li
                            key={type}
                            className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] tabular-nums"
                          >
                            <span aria-hidden="true">{AWARD_LABEL[type].icon} </span>
                            {t("awardCount", { award: m(AWARD_LABEL[type].name), count: entry.counts[type] ?? 0 })}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ChampionsBySeason({
  groupId,
  seasons,
  nameOf,
}: {
  groupId: string;
  seasons: SeasonSnapshot[];
  nameOf: (playerId: string) => string;
}) {
  const t = useTranslations("seasons");
  const awardsCopy = useTranslations("awards");
  const m = useMessage();
  const locale = useLocale();
  const years = [...new Set(seasons.map((s) => s.season.slice(0, 4)))];
  return (
    <section aria-labelledby="champions-title" className="space-y-3">
      <h2 id="champions-title" className="font-heading text-lg font-bold">{awardsCopy("championsBySeason")}</h2>
      {years.map((year) => (
        <div key={year} className="space-y-2">
          <h3 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">{year}</h3>
          <ul className="space-y-2">
            {seasons.filter((s) => s.season.startsWith(year)).map((snapshot) => {
              const name = m(seasonLabel(snapshot.season));
              const others = seasonPodium(snapshot.standings.standings, snapshot.awards, nameOf, locale)
                .filter((place) => place.rank > 1 && place.points !== null);
              return (
                <li key={snapshot.season}>
                  <Link
                    href={seasonLinkPath(groupId, snapshot.season)}
                    className="block rounded-4xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <Card className="hover:bg-muted/40">
                      <CardContent className="space-y-1 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-heading font-bold">{name}</span>
                          <span className="flex gap-1 text-xs text-muted-foreground">
                            {snapshot.version > 1 && (
                              <span className="rounded-full border border-border px-2 py-0.5">{t("corrected")}</span>
                            )}
                            <span aria-hidden="true">→</span>
                          </span>
                        </div>
                        <p className="text-sm">
                          {snapshot.champions.length > 0 && <span aria-hidden="true">🏆 </span>}
                          {m(championLine(snapshot.champions, "closed", nameOf, locale))}
                        </p>
                        {others.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {others.map((place) => `${m(ordinal(place.rank))} ${m(joinNamesSorted(place.playerIds, nameOf, locale))}`).join(" · ")}
                          </p>
                        )}
                        <span className="sr-only">{t("history.viewRecap")}</span>
                      </CardContent>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
