"use client";

import { useState } from "react";
import Link from "next/link";
import { Ball } from "@/components/layout/ball";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { TabHeader } from "@/components/layout/page-header";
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
import { isSampleGroup } from "@padelaso/domain/groups";
import { buildSeasonOptions, defaultSeasonId } from "@padelaso/domain/season-lifecycle";
import { getSeasonMatches, seasonKeyOf } from "@padelaso/domain/seasons";
import { useGroup } from "@/components/group/group-provider";
import {
  filterEventsToMatches,
  getGroupResults,
  getEventLeaderboards,
  getEventRecords,
  getCountedMatches,
  getPairStats,
  getHeadToHeadStats,
  getMvpRankings,
  computeFunAwards,
} from "@padelaso/domain/stats";
import { FUN_AWARD_CONFIGS } from "@padelaso/domain/events";
import { buildPlayerMap, cn } from "@/lib/utils";
import type { Match, PlayerId } from "@padelaso/domain/types";

import { daysLeft, seasonName } from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";
import { PeriodSelector } from "@/app/stats/_components/season-selector";
import { PlayerFilter } from "@/app/stats/_components/player-filter";
import { GeneralTab } from "@/app/stats/_components/general-tab";
import { ParejasTab } from "@/app/stats/_components/parejas-tab";
import { EventosTab } from "@/app/stats/_components/eventos-tab";
import { AskAssistant } from "@/app/stats/_components/ask-assistant";
import { SeasonTab } from "@/app/stats/_components/season-tab";
import { CombosPreview, CombosSection } from "@/app/stats/_components/combos";
import { SeasonNotice } from "@/app/stats/_components/season-notice";
import { useSeasonNotice } from "@/lib/season-notices";
import { LoadingStatus } from "@/components/layout/loading-fallback";

const viewLabel = { ranking: "tabs.ranking", parejas: "tabs.pairs", eventos: "tabs.events" } as const;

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
  const t = useTranslations("stats.seasonLink");
  if (!groupId || groupId === activeGroup?.id) return null;
  const linkedGroup = groups.find((g) => g.id === groupId);
  return linkedGroup ? (
    <div role="note" className="space-y-2 rounded-2xl border border-border p-4 text-sm">
      <p>{t("otherGroup", { emoji: linkedGroup.emoji, name: linkedGroup.name })}</p>
      <Button
        variant="outline"
        onClick={() => {
          setActiveGroupId(linkedGroup.id);
          onSwitch?.();
          // Re-fetch this shared link with the new active group cookie.
          router.refresh();
        }}
      >
        {t("viewIn", { name: linkedGroup.name })}
      </Button>
    </div>
  ) : (
    <p role="note" className="rounded-2xl border border-border p-4 text-sm">
      {t("noAccess")}
    </p>
  );
}

export function StatsPageContent({ link }: { link?: SeasonLink }) {
  const t = useTranslations("stats");
  const { activeGroup } = useGroup();
  // A prefetched empty page can outlive the group's first match.
  const { matches, loaded } = useMatches(activeGroup?.id);
  const linkElsewhere = link?.groupId != null && link.groupId !== activeGroup?.id;
  if (loaded && matches.length === 0) {
    return (
      <>
        <TabHeader title={t("title")} />
        <div className="min-h-[65dvh] flex flex-col items-center justify-center gap-6 px-4">
          {linkElsewhere && (
            <div className="w-full max-w-lg">
              <SeasonLinkNotice groupId={link.groupId} />
            </div>
          )}
          <div className={cn("text-center space-y-2", !linkElsewhere && "-mt-20")}>
            <Ball size={84} />
            <p className="text-muted-foreground">
              {t("empty.title")}
            </p>
            {activeGroup?.seasonsEnabled !== false && (
              <Link
                href="/matches/new"
                prefetch={false}
                className="inline-flex min-h-12 items-center rounded-xl border-[3px] border-ink bg-sun px-5 font-bold text-ink shadow-print"
              >
                {t("empty.recordMatch")}
              </Link>
            )}
          </div>
        </div>
      </>
    );
  }

  if (!loaded) return <><TabHeader title={t("title")} /><LoadingStatus /></>;
  return <StatsResults link={link} matches={matches} />;
}

function StatsResults({ link, matches: groupMatches }: { link?: SeasonLink; matches: Match[] }) {
  const t = useTranslations("stats");
  const format = useFormatter();
  const message = useMessage();
  const tCommon = useTranslations("common");
  const { activeGroup } = useGroup();
  const { players, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const { events: groupEvents, loaded: eventsLoaded } = useAllMatchEvents(activeGroup?.id);
  const { votes: groupVotes, loaded: votesLoaded } = useAllMatchVotes(activeGroup?.id);
  const matches = getCountedMatches(groupMatches);
  const events = filterEventsToMatches(groupEvents, matches);
  const votes = filterEventsToMatches(groupVotes, matches);
  const { elo } = useGroupElo(activeGroup?.id);
  const { user } = useAuth();
  const { competition, error: competitionError, retry: retryCompetition } = useCompetition(activeGroup?.id);

  const [rawTab, setTab] = useState<string | null>(null);
  const [periodChoice, setPeriodChoice] = useState<{ groupId?: string; value: string | null }>();
  const rawSeasonId = periodChoice?.groupId === activeGroup?.id ? periodChoice?.value : null;
  const setSeasonId = (value: string | null) => setPeriodChoice({ groupId: activeGroup?.id, value });

  const [rawSelectedPlayer, setSelectedPlayer] = useState<PlayerId | null>(null);

  const selectedPlayer =
    rawSelectedPlayer && players.some((p) => p.id === rawSelectedPlayer) ? rawSelectedPlayer : null;

  const playerMap = buildPlayerMap(players);

  // Seasons: on unless the group opted out (MAR-233).
  const seasonsEnabled = competition?.seasons.seasonsEnabled ?? activeGroup?.seasonsEnabled !== false;
  const tab = rawTab ?? "ranking";
  const seasonOptions = competition ? buildSeasonOptions(competition.seasons, competition.standings) : [];
  // A shared link opens its season when it is of the active group; for
  // another group, it says whether the viewer can switch to it.
  const otherGroupId = link?.groupId && link.groupId !== activeGroup?.id ? link.groupId : null;
  const linkedSeasonId =
    link?.season && !otherGroupId
      ? seasonOptions.find((o) => o.selectable && seasonKeyOf(o.season) === link.season)?.season.id
      : undefined;
  // A season of another group (or one no longer listed) falls back to the current one.
  const selectedSeasonId = seasonOptions.some((o) => o.selectable && o.season.id === rawSeasonId)
    ? rawSeasonId
    : (linkedSeasonId ?? defaultSeasonId(seasonOptions));
  const selectedSeason = seasonOptions.find((o) => o.season.id === selectedSeasonId)?.season;
  const selectedKey = selectedSeason ? seasonKeyOf(selectedSeason) : null;
  const showSeason = seasonsEnabled && rawSeasonId !== "all";
  // Ranking's parts, one at a time: the season (card, standings, awards, Combos), the Elo table, the period's results (and MVP).
  const [rawSection, setSection] = useState<"season" | "elo" | "results">("season");
  const sections = showSeason ? (["season", "elo", "results"] as const) : (["elo", "results"] as const);
  const section = (sections as readonly string[]).includes(rawSection) ? rawSection : sections[0];
  const sectionLabel = { season: t("tabs.season"), elo: t("elo.title"), results: t("general.results") };
  const inSeason = showSeason && Boolean(selectedSeason);
  const seasonMatches =
    inSeason && selectedSeason
      ? getSeasonMatches(matches, {
          timeZone: selectedSeason.timezone,
          season: seasonKeyOf(selectedSeason),
        })
      : [];
  const seasonEvents = filterEventsToMatches(events, seasonMatches);
  const myPlayerId = user ? (players.find((p) => p.userId === user.id)?.id ?? null) : null;
  // Count a notice as seen only when season standings are visible.
  const pageLoaded = playersLoaded && eventsLoaded && votesLoaded;
  const seasonNotice = useSeasonNotice(
    user?.id,
    competition?.seasons,
    pageLoaded && tab === "ranking" && inSeason && Boolean(selectedSeason),
  );

  // Every tab uses the same period. Elo always uses group history.
  const countedMatches = inSeason ? seasonMatches : matches;
  const countedEvents = inSeason ? seasonEvents : events;
  const matchIds = inSeason ? new Set(countedMatches.map((match) => match.id)) : null;
  const filteredEvents = selectedPlayer ? countedEvents.filter((e) => e.playerId === selectedPlayer) : countedEvents;

  const results = getGroupResults(
    players.map((p) => p.id),
    countedMatches,
  );
  const allStats = results.flatMap((stats) => {
    const player = playerMap.get(stats.playerId);
    return player ? [{ player, stats }] : [];
  });

  const leaderboards = getEventLeaderboards(filteredEvents, countedMatches);
  const eventRecords = getEventRecords(countedEvents, countedMatches);

  const pairStats = getPairStats(countedMatches);
  const h2hStats = getHeadToHeadStats(countedMatches);
  const mvpRankings = getMvpRankings(matchIds ? votes.filter((vote) => matchIds.has(vote.matchId)) : votes);
  const funAwards = computeFunAwards(filteredEvents, FUN_AWARD_CONFIGS);
  // Combos live in Temporada when there is one, otherwise under Resultados.
  const combos = (
    <CombosSection awards={funAwards} playerMap={playerMap} selectedPlayer={selectedPlayer} />
  );

  const filteredPairStats = selectedPlayer
    ? pairStats.filter((p) => p.player1Id === selectedPlayer || p.player2Id === selectedPlayer)
    : pairStats;

  const filteredH2H = selectedPlayer
    ? h2hStats.filter((h) => h.pair1.includes(selectedPlayer) || h.pair2.includes(selectedPlayer))
    : h2hStats;

  const selectedPlayerStats = selectedPlayer
    ? (allStats.find((s) => s.player.id === selectedPlayer)?.stats ?? null)
    : null;

  const playerMatches = selectedPlayer
    ? countedMatches
        .filter((m) => m.team1.includes(selectedPlayer) || m.team2.includes(selectedPlayer))
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    : [];

  const selectedPlayerName = selectedPlayer ? playerMap.get(selectedPlayer)?.name : undefined;
  // Two boxes about the period, two more about the chosen player or, for everyone, the group.
  const remaining = inSeason && selectedSeason?.status === "active" ? daysLeft(selectedSeason) : null;
  const counters = [
    {
      label: t("counters.matches"),
      value: selectedPlayer
        ? countedMatches.filter((m) => m.team1.includes(selectedPlayer) || m.team2.includes(selectedPlayer)).length
        : countedMatches.length,
    },
    {
      label: t("counters.events"),
      value: selectedPlayer ? countedEvents.filter((e) => e.playerId === selectedPlayer).length : countedEvents.length,
    },
    ...(selectedPlayer
      ? [
          {
            label: t("counters.winRate"),
            value: selectedPlayerStats ? format.number(selectedPlayerStats.winRate, { style: "percent" }) : "—",
          },
          { label: t("counters.streak"), value: Math.max(selectedPlayerStats?.currentStreak ?? 0, 0) },
        ]
      : [
          { label: t("counters.players"), value: results.length },
          ...(remaining != null ? [{ label: t("counters.daysLeft"), value: remaining }] : []),
        ]),
  ];
  const period = inSeason && selectedSeason ? message(seasonName(selectedSeason)) : t("period.all");

  if (!pageLoaded || (showSeason && !competition && !competitionError)) {
    return (
      <>
        <TabHeader title={t("title")} />
        <LoadingStatus />
      </>
    );
  }

  return (
    <>
      <TabHeader title={t("title")} />
      <div className="mx-auto max-w-lg px-4 pb-6">
        <Tabs value={tab} onValueChange={(value) => setTab(String(value))} className="gap-5">
          <div className="stats-controls pb-6 pt-1">
            <TabsList variant="line" className="mb-5 w-full min-h-0! justify-start gap-6 overflow-visible border-b-2 border-white/30 p-0">
              {(["ranking", "parejas", "eventos"] as const).map((value) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-auto! flex-none rounded-none px-0 pt-0 pb-2.5 text-base text-white/80 hover:not-data-active:text-white data-active:text-white after:bg-sun group-data-horizontal/tabs:after:-bottom-0.5 group-data-horizontal/tabs:after:h-1"
                >
                  {t(viewLabel[value])}
                </TabsTrigger>
              ))}
            </TabsList>
            {/* One sentence holds the three choices; each yellow word opens its picker. */}
            <p className="mb-5 font-heading text-[34px] leading-[1.3] text-white min-[400px]:text-[38px]">
              {t.rich(!seasonsEnabled ? "sentence.noPeriod" : inSeason ? "sentence.season" : "sentence.allTime", {
                view: t(viewLabel[tab as keyof typeof viewLabel] ?? "tabs.ranking"),
                player: selectedPlayerName ?? t("sentence.everyone"),
                period: inSeason && selectedSeason ? message(seasonName(selectedSeason)) : "",
                who: (chunks) => (
                  <PlayerFilter players={players} selectedPlayer={selectedPlayer} onSelect={setSelectedPlayer}>
                    {chunks}
                  </PlayerFilter>
                ),
                when: (chunks) => (
                  <PeriodSelector
                    options={seasonOptions}
                    selectedId={inSeason ? selectedSeason?.id : undefined}
                    onSelect={setSeasonId}
                  >
                    {chunks}
                  </PeriodSelector>
                ),
              })}
            </p>

            <div className="grid auto-cols-fr grid-flow-col gap-2">
              {counters.map(({ label, value }) => (
                <Card key={label} className="min-w-0">
                  <CardContent className="p-4">
                    <p className="text-2xl font-heading font-bold tabular-nums">{value}</p>
                    <p className="text-xs leading-tight wrap-break-word text-muted-foreground">{label}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
          <SeasonLinkNotice
            groupId={otherGroupId}
            onSwitch={() => {
              setTab(null);
              setSeasonId(null);
            }}
          />

          <TabsContent value="ranking" className="space-y-6">
            <div role="radiogroup" aria-label={t("tabs.ranking")} className="grid auto-cols-fr grid-flow-col gap-1 rounded-full border-[3px] border-line bg-card p-1">
              {sections.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={section === value}
                  onClick={() => setSection(value)}
                  className={cn(
                    "min-h-11 truncate rounded-full px-2 text-[13px] font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    section === value ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {sectionLabel[value]}
                </button>
              ))}
            </div>
            {section === "season" && (
              <>
                {seasonNotice.notice && (
                  <div className="mb-4">
                    <SeasonNotice notice={seasonNotice.notice} onDismiss={seasonNotice.dismiss} />
                  </div>
                )}
                {competitionError && !competition ? (
                  <div role="alert" className="space-y-2 rounded-2xl border border-border p-4 text-sm">
                    <p>{t("standingsError")}</p>
                    <Button variant="outline" onClick={retryCompetition}>
                      {tCommon("retry")}
                    </Button>
                  </div>
                ) : (
                  competition &&
                  selectedSeason && (
                    <SeasonTab
                      groupId={competition.groupId}
                      options={seasonOptions}
                      season={selectedSeason}
                      tables={competition.standings}
                      awards={competition.awards.find((a) => a.season === selectedKey)?.awards ?? []}
                      challenge={competition.challenges.find((c) => c.season === selectedKey)}
                      snapshots={competition.snapshots.filter((s) => s.season === selectedKey)}
                      ratings={elo?.ratings ?? []}
                      playerMap={playerMap}
                      seasonMatches={seasonMatches}
                      onSelectSeason={setSeasonId}
                      myPlayerId={myPlayerId}
                      highlightedPlayerId={selectedPlayer}
                      combos={combos}
                      combosPreview={
                        <CombosPreview awards={funAwards} playerMap={playerMap} selectedPlayer={selectedPlayer} />
                      }
                    />
                  )
                )}
              </>
            )}
            {section !== "season" && (
            <GeneralTab
              players={players}
              matches={countedMatches}
              playerMap={playerMap}
              allStats={allStats}
              period={period}
              mvpRankings={mvpRankings}
              funAwards={funAwards}
              selectedPlayer={selectedPlayer}
              selectedPlayerStats={selectedPlayerStats}
              playerMatches={playerMatches}
              elo={elo}
              seasonsEnabled={seasonsEnabled}
              section={section}
              showCombos={!showSeason}
            />
            )}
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

        {/* Assistants can't read the sample group. */}
        {!isSampleGroup(activeGroup?.id) && <div className="mt-10"><AskAssistant /></div>}
      </div>
    </>
  );
}
