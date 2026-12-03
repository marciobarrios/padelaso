"use client";

import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { PlayerCardTrigger } from "@/components/players/player-card-dialog";
import { MatchCard } from "@/components/match/match-card";
import { getEventConfig } from "@padelaso/domain/events";
import {
  getRecentForm,
  type PlayerStats,
  type RankedPlayerStats,
  type FunAwardResult,
} from "@padelaso/domain/stats";
import type { Player, PlayerId, Match, MatchEventType } from "@padelaso/domain/types";
import type { GroupElo } from "@padelaso/domain/elo";
import { useMessage, type WriteMessage } from "@/i18n/message";
import { EloRanking } from "./elo-ranking";

function getAwardDescription(events: MatchEventType[], m: WriteMessage): string {
  const counts = new Map<MatchEventType, number>();
  for (const e of events) {
    counts.set(e, (counts.get(e) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([type, n]) => {
      const label = m(getEventConfig(type).label);
      return n > 1 ? `${n}× ${label}` : label;
    })
    .join(" + ");
}

interface GeneralTabProps {
  players: Player[];
  matches: Match[];
  playerMap: Map<PlayerId, Player>;
  allStats: { player: Player; stats: RankedPlayerStats }[];
  minimumMatchesForRanking: number;
  mvpRankings: { playerId: PlayerId; count: number }[];
  funAwards: FunAwardResult[];
  selectedPlayer: PlayerId | null;
  selectedPlayerStats: PlayerStats | null;
  playerMatches: Match[];
  /** The group's Elo; undefined while loading. */
  elo?: GroupElo;
  seasonsEnabled: boolean;
}

export function GeneralTab({
  matches,
  playerMap,
  allStats,
  minimumMatchesForRanking,
  mvpRankings,
  funAwards,
  selectedPlayer,
  selectedPlayerStats,
  playerMatches,
  elo,
  seasonsEnabled,
}: GeneralTabProps) {
  const t = useTranslations("stats.general");
  const m = useMessage();
  const selectedPlayerObj = selectedPlayer
    ? playerMap.get(selectedPlayer)
    : null;
  const establishedStats = allStats.filter(({ stats }) => !stats.provisional);
  const provisionalStats = allStats.filter(({ stats }) => stats.provisional);
  const visibleAwards = funAwards.filter((award) => award.leaders.length > 0);

  const renderRanking = (
    entries: typeof allStats,
    provisional: boolean,
  ) => (
    <div className="space-y-2">
      {entries.map(({ player, stats }, i) => (
        <Card key={player.id}>
          <CardContent className="p-0">
            <PlayerCardTrigger player={player} className="grid w-full grid-cols-[auto_auto_minmax(0,1fr)_auto] gap-x-2.5 p-3 sm:gap-x-3">
              <span className="w-5 text-center text-lg font-heading font-bold text-muted-foreground sm:w-6">
                {provisional ? "—" : i + 1}
              </span>
              <PlayerAvatar emoji={player.emoji} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{player.name}</p>
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate text-xs text-muted-foreground">
                    {t("record", { wins: stats.wins, losses: stats.losses, matches: stats.matches })}
                  </p>
                  <RecentFormDots playerId={player.id} matches={matches} />
                </div>
              </div>
              <div className="ml-0.5 shrink-0 text-right">
                <p className="flex items-baseline justify-end gap-1 tabular-nums">
                  <span className="text-xs text-muted-foreground">{t("index")}</span>
                  <span className="text-base font-semibold text-foreground">
                    {Math.round(stats.rankingScore * 100)}
                  </span>
                </p>
                <p className="flex items-center justify-end gap-1.5 whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                  <span
                    aria-label={t("winRate", { percent: Math.round(stats.winRate * 100) })}
                  >
                    <span aria-hidden="true">
                      {t("winRateShort", { percent: Math.round(stats.winRate * 100) })}
                    </span>
                  </span>
                  {stats.currentStreak !== 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        aria-label={t("streak", {
                          count: Math.abs(stats.currentStreak),
                          result: stats.currentStreak > 0 ? "win" : "loss",
                        })}
                        className={
                          stats.currentStreak > 0
                            ? "text-primary"
                            : "text-destructive"
                        }
                      >
                        <span aria-hidden="true">
                          {stats.currentStreak > 0 ? "🔥" : "💀"}{" "}
                          {Math.abs(stats.currentStreak)}
                        </span>
                      </span>
                    </>
                  )}
                </p>
              </div>
            </PlayerCardTrigger>
          </CardContent>
        </Card>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Personal stats when filtered */}
      {selectedPlayer && selectedPlayerStats && selectedPlayerObj && (
        <Card>
          <CardContent className="p-4">
            <PlayerCardTrigger player={selectedPlayerObj} className="mb-3 w-full gap-3">
              <PlayerAvatar emoji={selectedPlayerObj.emoji} size="md" />
              <div>
                <p className="font-medium">{selectedPlayerObj.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t("personalStats")}
                </p>
              </div>
            </PlayerCardTrigger>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-2xl font-heading font-bold">
                  {selectedPlayerStats.matches}
                </p>
                <p className="text-xs text-muted-foreground">{t("matches")}</p>
              </div>
              <div>
                <p className="text-2xl font-heading font-bold text-primary">
                  {selectedPlayerStats.wins}
                </p>
                <p className="text-xs text-muted-foreground">{t("wins")}</p>
              </div>
              <div>
                <p className="text-2xl font-heading font-bold text-destructive">
                  {selectedPlayerStats.losses}
                </p>
                <p className="text-xs text-muted-foreground">{t("losses")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Win rate leaderboard OR player matches */}
      {selectedPlayer ? (
        <div>
          <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">
            {t("matches")}
          </h2>
          <div className="space-y-2">
            {playerMatches.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                playerMap={playerMap}
                highlightPlayerId={selectedPlayer ?? undefined}
              />
            ))}
          </div>
        </div>
      ) : (
        <div>
          <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">
            {t("ranking")}
          </h2>
          <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
            {t("explainer")}
          </p>
          {establishedStats.length > 0 && renderRanking(establishedStats, false)}
          {provisionalStats.length > 0 && (
            <details
              className={`group/provisional border-t border-border${establishedStats.length > 0 ? " mt-5" : ""}`}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md py-3 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 text-xs font-medium">
                  {t("provisional", { count: minimumMatchesForRanking })}
                </span>
                <span className="text-xs tabular-nums">
                  ({provisionalStats.length})
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="ml-auto size-4 shrink-0 group-open/provisional:rotate-180"
                />
              </summary>
              <div className="pt-1">{renderRanking(provisionalStats, true)}</div>
            </details>
          )}
        </div>
      )}

      {elo && (
        <EloRanking
          elo={elo}
          playerMap={playerMap}
          selectedPlayer={selectedPlayer}
          seasonsEnabled={seasonsEnabled}
        />
      )}

      {/* MVP Rankings */}
      {mvpRankings.length > 0 && (
        <details className="group/mvp border-t border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md py-3 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <h2 className="text-sm font-medium uppercase tracking-wider">
              🏆 MVP
            </h2>
            <ChevronDown
              aria-hidden="true"
              className="ml-auto size-4 shrink-0 group-open/mvp:rotate-180"
            />
          </summary>
          <div className="space-y-2 pt-1">
            {mvpRankings.slice(0, 3).map((mvp, i) => {
              const p = playerMap.get(mvp.playerId);
              if (!p) return null;
              return (
                <Card key={mvp.playerId}>
                  <CardContent className="p-3 flex items-center gap-3">
                    <span className="text-lg font-heading font-bold w-6 text-center text-muted-foreground">
                      {i + 1}
                    </span>
                    <PlayerCardTrigger player={p} className="flex-1 gap-3">
                      <PlayerAvatar emoji={p.emoji} size="sm" />
                      <span className="truncate text-sm font-medium">{p.name}</span>
                    </PlayerCardTrigger>
                    <Badge variant="secondary">
                      {t("votes", { count: mvp.count })}
                    </Badge>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </details>
      )}

      {/* Logros */}
      {visibleAwards.length > 0 && (
        <details className="group/awards border-t border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md py-3 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <h2 className="text-sm font-medium uppercase tracking-wider">
              {t("achievements")}
            </h2>
            <span className="text-xs tabular-nums">({visibleAwards.length})</span>
            <ChevronDown
              aria-hidden="true"
              className="ml-auto size-4 shrink-0 group-open/awards:rotate-180"
            />
          </summary>
          <div className="grid grid-cols-2 gap-3 pt-1">
            {visibleAwards.map((award) => {
              return (
                <Card key={award.id}>
                  <CardContent className="p-3 text-center space-y-1.5">
                    <p className="text-2xl">{award.emoji}</p>
                    <p className="text-xs font-medium">{m(award.title)}</p>
                    <p className="text-xs text-muted-foreground mb-2">
                      {getAwardDescription(award.events, m)}
                    </p>
                    <div className="space-y-1">
                      {award.leaders.map((leader) => {
                        const player = playerMap.get(leader.playerId);
                        if (!player) return null;
                        return (
                          <div
                            key={leader.playerId}
                            className="flex items-center justify-between"
                          >
                            {!selectedPlayer ? (
                              <PlayerCardTrigger player={player} className="gap-1.5">
                                <PlayerAvatar
                                  emoji={player.emoji}
                                  size="sm"
                                  className="size-5 text-xs"
                                />
                                <span className="text-xs truncate">
                                  {player.name}
                                </span>
                              </PlayerCardTrigger>
                            ) : (
                              <span />
                            )}
                            <span className="text-xs text-muted-foreground">
                              {t("times", { count: leader.count })}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}

// ---------- Recent form dots ----------

function RecentFormDots({
  playerId,
  matches,
}: {
  playerId: PlayerId;
  matches: Match[];
}) {
  const form = useMemo(
    () => getRecentForm(playerId, matches),
    [playerId, matches],
  );
  if (form.length === 0) return null;
  return (
    <div className="flex shrink-0 gap-0.5">
      {form.map((result, i) => (
        <span
          key={i}
          className={`size-1.5 rounded-full ${
            result === "W" ? "bg-primary" : "bg-destructive"
          }`}
        />
      ))}
    </div>
  );
}
