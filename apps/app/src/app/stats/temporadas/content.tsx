"use client";

import Link from "next/link";
import type { SeasonSnapshot } from "@padelaso/data/queries";
import { SEASON_COPY, seasonShortName } from "@padelaso/domain/season-copy";
import { AWARD_LABEL, buildHallOfFame, championLine, joinNamesSorted, seasonLinkPath, seasonPodium } from "@padelaso/domain/season-recap";
import { SEASON_AWARD_TYPES } from "@padelaso/domain/season-awards";
import { seasonLabel } from "@padelaso/domain/elo-display";
import { PageHeader } from "@/components/layout/page-header";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useGroup } from "@/components/group/group-provider";
import { useCompetition, usePlayers } from "@/lib/db-hooks";
import { DELETED_PLAYER_LABEL } from "@/lib/match-team";

/** Each closed season's current result: its latest snapshot version, newest season first. */
function finalizedSeasons(snapshots: readonly SeasonSnapshot[]): SeasonSnapshot[] {
  const latest = new Map<string, SeasonSnapshot>();
  for (const snapshot of snapshots) {
    const current = latest.get(snapshot.season);
    if (!current || snapshot.version > current.version) latest.set(snapshot.season, snapshot);
  }
  return [...latest.values()].sort((a, b) => (a.season < b.season ? 1 : -1));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * «Campeones y salón de la fama» (MAR-236 §4.8): trophy counts per player and
 * every closed season's champions, by year, from the finalized snapshots
 * (MAR-240). Only what people won; never a «worst» list.
 */
export function SeasonHistoryContent() {
  const { activeGroup } = useGroup();
  const { players } = usePlayers(activeGroup?.id);
  const { competition, error, retry } = useCompetition(activeGroup?.id);
  const playerMap = new Map(players.map((player) => [player.id, player]));
  const nameOf = (playerId: string) => playerMap.get(playerId)?.name ?? DELETED_PLAYER_LABEL;

  let body: React.ReactNode;
  if (error && !competition) {
    body = (
      <div role="alert" className="space-y-2 rounded-2xl border border-border p-4 text-sm">
        <p>No se pudo cargar el historial de temporadas.</p>
        <Button variant="outline" onClick={retry}>Reintentar</Button>
      </div>
    );
  } else if (!competition) {
    body = (
      <div className="space-y-2" aria-busy="true" aria-label="Cargando historial">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-2xl" />)}
      </div>
    );
  } else if (!competition.seasons.seasonsEnabled) {
    body = <p className="rounded-2xl bg-muted/40 p-4 text-sm">{SEASON_COPY.disabledNotice}</p>;
  } else {
    const seasons = finalizedSeasons(competition.snapshots);
    const current = competition.seasons.seasons.find((season) => season.status === "active");
    body = seasons.length === 0 ? (
      <p className="rounded-2xl bg-muted/40 p-4 text-center text-sm">
        Aún no se ha cerrado ninguna temporada.
        {current && <> El primer campeón saldrá al cerrar la {seasonShortName(current)}.</>}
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
      <PageHeader title="Campeones" backHref="/stats" />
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
  const entries = buildHallOfFame(seasons, nameOf);
  return (
    <section aria-labelledby="hall-of-fame-title" className="space-y-3">
      <div>
        <h2 id="hall-of-fame-title" className="font-heading text-lg font-bold">Salón de la fama</h2>
        <p className="text-xs text-muted-foreground">
          Títulos y trofeos de {plural(seasons.length, "temporada cerrada", "temporadas cerradas")}.
        </p>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-2xl bg-muted/40 p-4 text-sm">Nadie ha ganado trofeos todavía.</p>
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
                              {plural(entry.titles, "título", "títulos")} ·{" "}
                            </>
                          )}
                          {plural(entry.trophies, "trofeo", "trofeos")}
                        </span>
                      </p>
                      <ul className="mt-1 flex flex-wrap gap-1" aria-label={`Trofeos de ${nameOf(entry.playerId)}`}>
                        {SEASON_AWARD_TYPES.filter((type) => entry.counts[type]).map((type) => (
                          <li
                            key={type}
                            className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] tabular-nums"
                          >
                            <span aria-hidden="true">{AWARD_LABEL[type].icon} </span>
                            {AWARD_LABEL[type].name} ×{entry.counts[type]}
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
  const years = [...new Set(seasons.map((s) => s.season.slice(0, 4)))];
  return (
    <section aria-labelledby="champions-title" className="space-y-3">
      <h2 id="champions-title" className="font-heading text-lg font-bold">Campeones por temporada</h2>
      {years.map((year) => (
        <div key={year} className="space-y-2">
          <h3 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">{year}</h3>
          <ul className="space-y-2">
            {seasons.filter((s) => s.season.startsWith(year)).map((snapshot) => {
              const name = seasonLabel(snapshot.season);
              const others = seasonPodium(snapshot.standings.standings, snapshot.awards, nameOf)
                .filter((place) => place.rank > 1 && place.playerIds.length > 0);
              return (
                <li key={snapshot.season}>
                  <Link
                    href={seasonLinkPath(groupId, snapshot.season)}
                    className="block rounded-4xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    aria-label={`${name}: ver resumen`}
                  >
                    <Card className="hover:bg-muted/40">
                      <CardContent className="space-y-1 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-heading font-bold">{name}</span>
                          <span className="flex gap-1 text-xs text-muted-foreground">
                            {snapshot.version > 1 && (
                              <span className="rounded-full border border-border px-2 py-0.5">Corregida</span>
                            )}
                            <span aria-hidden="true">→</span>
                          </span>
                        </div>
                        <p className="text-sm">
                          {snapshot.champions.length > 0 && <span aria-hidden="true">🏆 </span>}
                          {championLine(snapshot.champions, "closed", nameOf)}
                        </p>
                        {others.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {others.map((place) => `${place.rank}.º ${joinNamesSorted(place.playerIds, nameOf)}`).join(" · ")}
                          </p>
                        )}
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
