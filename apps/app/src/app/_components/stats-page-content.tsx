"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  usePlayers,
  useMatches,
  useAllMatchEvents,
  useAllMatchVotes,
  useGroupElo,
} from "@/lib/db-hooks";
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
import { StatsPageSkeleton } from "@/components/layout/skeletons";
import { PlayerCardDialog } from "@/components/players/player-card-dialog";

export function StatsPageContent() {
  const { activeGroup } = useGroup();
  const { players, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const { matches, loaded: matchesLoaded } = useMatches(activeGroup?.id);
  const { events, loaded: eventsLoaded } = useAllMatchEvents(activeGroup?.id);
  const { votes, loaded: votesLoaded } = useAllMatchVotes(activeGroup?.id);
  const { elo } = useGroupElo(activeGroup?.id);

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

  const timeFilteredMatches = filterMatchesFrom(matches, cutoffMs);

  const timeFilteredEvents =
    cutoffMs == null ? events : filterEventsToMatches(events, timeFilteredMatches);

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
        <Tabs defaultValue="general" className="gap-4">
          <TabsList className="w-full">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="parejas">Parejas</TabsTrigger>
            <TabsTrigger value="eventos">Eventos</TabsTrigger>
          </TabsList>

          <TimeRangeFilter value={timeRange} onChange={onTimeRangeChange} />

          <div className="grid grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-4 text-center">
                <p className="text-3xl font-heading font-bold">
                  {selectedPlayer
                    ? playerMatches.length
                    : timeFilteredMatches.length}
                </p>
                <p className="text-xs text-muted-foreground">Partidos</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 text-center">
                <p className="text-3xl font-heading font-bold">
                  {filteredEvents.length}
                </p>
                <p className="text-xs text-muted-foreground">Eventos</p>
              </CardContent>
            </Card>
          </div>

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
              elo={elo?.groupId === activeGroup?.id ? elo : undefined}
              seasonsEnabled={activeGroup?.seasonsEnabled !== false}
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
