"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  usePlayers,
  useMatches,
  useAllMatchEvents,
  useAllMatchVotes,
  useGroupElo,
  useCompetition,
} from "@/lib/db-hooks";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { buildSeasonOptions, defaultSeasonId } from "@padelaso/domain/season-lifecycle";
import { getSeasonMatches, seasonKeyOf } from "@padelaso/domain/seasons";
import { useGroup } from "@/components/group/group-provider";
import {
  filterEventsToMatches,
  filterMatchesFrom,
  getGroupRanking,
  getTimeRangeCutoff,
  getEventLeaderboards,
  getEventRecords,
  getPairStats,
  getHeadToHeadStats,
  getMvpRankings,
  computeFunAwards,
  type TimeRange,
} from "@padelaso/domain/stats";
import { FUN_AWARD_CONFIGS } from "@padelaso/domain/events";
import { buildPlayerMap } from "@/lib/utils";
import type { PlayerId } from "@padelaso/domain/types";

import { PlayerFilter } from "@/app/stats/_components/player-filter";
import { TimeRangeFilter } from "@/app/stats/_components/time-range-filter";
import { GeneralTab } from "@/app/stats/_components/general-tab";
import { ParejasTab } from "@/app/stats/_components/parejas-tab";
import { EventosTab } from "@/app/stats/_components/eventos-tab";
import { AskAssistant } from "@/app/stats/_components/ask-assistant";
import { SeasonTab } from "@/app/stats/_components/season-tab";
import { StatsPageSkeleton } from "@/components/layout/skeletons";
import { PlayerCardDialog } from "@/components/players/player-card-dialog";

/** A shared season link (`/stats?grupo=…&temporada=…`, see seasonShareLink). */
export interface SeasonLink {
  groupId: string | null;
  season: string | null;
}

/**
 * What a shared link of another group says: a switch when the viewer is in
 * that group, otherwise that only its members can see it. Shows nothing of it.
 */
export function SeasonLinkNotice({ groupId, onSwitch }: { groupId: string | null; onSwitch?: () => void }) {
  const { activeGroup, groups, setActiveGroupId } = useGroup();
  const router = useRouter();
  if (!groupId || groupId === activeGroup?.id) return null;
  const linkedGroup = groups.find((g) => g.id === groupId);
  return linkedGroup ? (
    <div role="note" className="space-y-2 rounded-2xl border border-border p-4 text-sm">
      <p>Este resumen es de otro de tus grupos: {linkedGroup.emoji} {linkedGroup.name}.</p>
      <Button
        variant="outline"
        onClick={() => {
          setActiveGroupId(linkedGroup.id);
          onSwitch?.();
          // The page was rendered for the other group (an empty one has no
          // client data): render it again for this one, still on the link.
          router.refresh();
        }}
      >
        Ver en {linkedGroup.name}
      </Button>
    </div>
  ) : (
    <p role="note" className="rounded-2xl border border-border p-4 text-sm">
      No puedes ver esa temporada: solo la ven los miembros de su grupo.
    </p>
  );
}

export function StatsPageContent({ link }: { link?: SeasonLink }) {
  const { activeGroup } = useGroup();
  const { players, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const { matches, loaded: matchesLoaded } = useMatches(activeGroup?.id);
  const { events, loaded: eventsLoaded } = useAllMatchEvents(activeGroup?.id);
  const { votes, loaded: votesLoaded } = useAllMatchVotes(activeGroup?.id);
  const { elo } = useGroupElo(activeGroup?.id);
  const { user } = useAuth();
  const { competition, error: competitionError, retry: retryCompetition } =
    useCompetition(activeGroup?.id);

  const [rawTab, setTab] = useState<string | null>(null);
  const [rawSeasonId, setSeasonId] = useState<string | null>(null);

  const [rawSelectedPlayer, setSelectedPlayer] = useState<PlayerId | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>("all");
  const [cutoffMs, setCutoffMs] = useState<number | null>(null);

  const onTimeRangeChange = (value: TimeRange) => {
    setTimeRange(value);
    setCutoffMs(getTimeRangeCutoff(value));
  };

  const selectedPlayer =
    rawSelectedPlayer && players.some((p) => p.id === rawSelectedPlayer)
      ? rawSelectedPlayer
      : null;

  const playerMap = buildPlayerMap(players);

  // Seasons: on unless the group opted out (MAR-233).
  const seasonsEnabled =
    competition?.seasons.seasonsEnabled ?? activeGroup?.seasonsEnabled !== false;
  const tab =
    rawTab === "temporada" && !seasonsEnabled
      ? "general"
      : (rawTab ?? (seasonsEnabled ? "temporada" : "general"));
  const seasonOptions = competition
    ? buildSeasonOptions(competition.seasons, competition.standings)
    : [];
  // A shared link opens its season when it is of the active group; for
  // another group, it says whether the viewer can switch to it.
  const otherGroupId = link?.groupId && link.groupId !== activeGroup?.id ? link.groupId : null;
  const linkedSeasonId = link?.season && !otherGroupId
    ? seasonOptions.find((o) => o.selectable && seasonKeyOf(o.season) === link.season)?.season.id
    : undefined;
  // A season of another group (or one no longer listed) falls back to the current one.
  const selectedSeasonId = seasonOptions.some(
    (o) => o.selectable && o.season.id === rawSeasonId,
  )
    ? rawSeasonId
    : (linkedSeasonId ?? defaultSeasonId(seasonOptions));
  const selectedSeason = seasonOptions.find(
    (o) => o.season.id === selectedSeasonId,
  )?.season;
  const selectedKey = selectedSeason ? seasonKeyOf(selectedSeason) : null;
  const seasonMatches = selectedSeason
    ? getSeasonMatches(matches, {
        timeZone: selectedSeason.timezone,
        season: seasonKeyOf(selectedSeason),
      })
    : [];
  const seasonEvents = filterEventsToMatches(events, seasonMatches);
  const myPlayerId = user
    ? players.find((p) => p.userId === user.id)?.id ?? null
    : null;

  const timeFilteredMatches = filterMatchesFrom(matches, cutoffMs);

  const timeFilteredEvents =
    cutoffMs == null ? events : filterEventsToMatches(events, timeFilteredMatches);

  // The counters follow the open tab: the selected season or the time range.
  const countedMatches = tab === "temporada" ? seasonMatches : timeFilteredMatches;
  const countedEvents = tab === "temporada" ? seasonEvents : timeFilteredEvents;

  const filteredEvents = selectedPlayer
    ? timeFilteredEvents.filter((e) => e.playerId === selectedPlayer)
    : timeFilteredEvents;

  const { minimumMatches: minimumMatchesForRanking, ranked: rankedStats } =
    getGroupRanking(
      players.map((p) => p.id),
      timeFilteredMatches,
    );
  const allStats = rankedStats.flatMap((stats) => {
    const player = playerMap.get(stats.playerId);
    return player ? [{ player, stats }] : [];
  });

  const leaderboards = getEventLeaderboards(filteredEvents, timeFilteredMatches);
  const eventRecords = getEventRecords(timeFilteredEvents, timeFilteredMatches);

  const pairStats = getPairStats(timeFilteredMatches);
  const h2hStats = getHeadToHeadStats(timeFilteredMatches);
  const mvpRankings = getMvpRankings(votes);
  const funAwards = computeFunAwards(filteredEvents, FUN_AWARD_CONFIGS);

  const filteredPairStats = selectedPlayer
    ? pairStats.filter(
        (p) =>
          p.player1Id === selectedPlayer || p.player2Id === selectedPlayer
      )
    : pairStats;

  const filteredH2H = selectedPlayer
    ? h2hStats.filter(
        (h) =>
          h.pair1.includes(selectedPlayer) || h.pair2.includes(selectedPlayer)
      )
    : h2hStats;

  const selectedPlayerStats = selectedPlayer
    ? allStats.find((s) => s.player.id === selectedPlayer)?.stats ?? null
    : null;

  const playerMatches = selectedPlayer
    ? timeFilteredMatches
        .filter(
          (m) =>
            m.team1.includes(selectedPlayer) ||
            m.team2.includes(selectedPlayer)
        )
        .sort(
          (a, b) =>
            new Date(b.date).getTime() - new Date(a.date).getTime()
        )
    : [];

  if (!matchesLoaded || !playersLoaded || !eventsLoaded || !votesLoaded) {
    return (
      <>
        <PageHeader title="Stats" />
        <StatsPageSkeleton />
      </>
    );
  }

  return (
    <PlayerCardDialog
      key={activeGroup?.id}
      players={players}
      matches={timeFilteredMatches}
      events={timeFilteredEvents}
      period={timeRange === "all" ? "Todo el historial" : `Últimos ${timeRange === "30d" ? 30 : 90} días`}
    >
      <PageHeader
        title="Stats"
        action={
          <PlayerFilter
            players={players}
            selectedPlayer={selectedPlayer}
            onSelect={setSelectedPlayer}
          />
        }
      />
      <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
        <SeasonLinkNotice
          groupId={otherGroupId}
          // Land on the linked season, whatever tab or season was open.
          onSwitch={() => {
            setTab(null);
            setSeasonId(null);
          }}
        />
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(String(value))}
          className="gap-4"
        >
          <TabsList className="w-full">
            {seasonsEnabled && (
              <TabsTrigger value="temporada">Temporada</TabsTrigger>
            )}
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="parejas">Parejas</TabsTrigger>
            <TabsTrigger value="eventos">Eventos</TabsTrigger>
          </TabsList>

          {/* The season selector replaces the time range on Temporada. */}
          {tab !== "temporada" && (
            <TimeRangeFilter value={timeRange} onChange={onTimeRangeChange} />
          )}

          <div className="grid grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-4 text-center">
                <p className="text-3xl font-heading font-bold">
                  {selectedPlayer
                    ? countedMatches.filter(
                        (m) =>
                          m.team1.includes(selectedPlayer) ||
                          m.team2.includes(selectedPlayer),
                      ).length
                    : countedMatches.length}
                </p>
                <p className="text-xs text-muted-foreground">Partidos</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 text-center">
                <p className="text-3xl font-heading font-bold">
                  {selectedPlayer
                    ? countedEvents.filter((e) => e.playerId === selectedPlayer).length
                    : countedEvents.length}
                </p>
                <p className="text-xs text-muted-foreground">Eventos</p>
              </CardContent>
            </Card>
          </div>

          {seasonsEnabled && (
            <TabsContent value="temporada">
              {competitionError && !competition ? (
                <div role="alert" className="space-y-2 rounded-2xl border border-border p-4 text-sm">
                  <p>No se pudo cargar la clasificación.</p>
                  <Button variant="outline" onClick={retryCompetition}>
                    Reintentar
                  </Button>
                </div>
              ) : competition && selectedSeason ? (
                <SeasonTab
                  groupId={competition.groupId}
                  options={seasonOptions}
                  season={selectedSeason}
                  tables={competition.standings}
                  awards={competition.awards.find((a) => a.season === selectedKey)?.awards ?? []}
                  snapshots={competition.snapshots.filter((s) => s.season === selectedKey)}
                  ratings={elo?.ratings ?? []}
                  playerMap={playerMap}
                  seasonMatches={seasonMatches}
                  onSelectSeason={setSeasonId}
                  myPlayerId={myPlayerId}
                  highlightedPlayerId={selectedPlayer}
                />
              ) : (
                <div className="space-y-2" aria-busy="true" aria-label="Cargando clasificación">
                  <Skeleton className="h-11 w-full rounded-full" />
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-[66px] w-full rounded-2xl" />
                  ))}
                </div>
              )}
            </TabsContent>
          )}

          <TabsContent value="general">
            <GeneralTab
              players={players}
              matches={timeFilteredMatches}
              playerMap={playerMap}
              allStats={allStats}
              minimumMatchesForRanking={minimumMatchesForRanking}
              mvpRankings={mvpRankings}
              funAwards={funAwards}
              selectedPlayer={selectedPlayer}
              selectedPlayerStats={selectedPlayerStats}
              playerMatches={playerMatches}
              elo={elo}
              seasonsEnabled={seasonsEnabled}
            />
          </TabsContent>

          <TabsContent value="parejas">
            <ParejasTab
              playerMap={playerMap}
              filteredPairStats={filteredPairStats}
              filteredH2H={filteredH2H}
              selectedPlayer={selectedPlayer}
            />
          </TabsContent>

          <TabsContent value="eventos">
            <EventosTab
              leaderboards={leaderboards}
              eventRecords={eventRecords}
              playerMap={playerMap}
              selectedPlayer={selectedPlayer}
            />
          </TabsContent>
        </Tabs>

        <AskAssistant />
      </div>
    </PlayerCardDialog>
  );
}
