"use client";

import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { PlayerLink } from "@/components/players/player-link";
import { MatchCard } from "@/components/match/match-card";
import {
  getRecentForm,
  type PlayerStats,
  type FunAwardResult,
} from "@padelaso/domain/stats";
import type { Player, PlayerId, Match } from "@padelaso/domain/types";
import type { GroupElo } from "@padelaso/domain/elo";
import { EloRanking } from "./elo-ranking";
import { RankingRow } from "./ranking-row";
import { CombosSection } from "./combos";

interface GeneralTabProps {
  players: Player[];
  matches: Match[];
  playerMap: Map<PlayerId, Player>;
  /** «Resultados»: each player's record in the period, most matches first. */
  allStats: { player: Player; stats: PlayerStats }[];
  /** The time range, e.g. «Últimos 30 días». */
  period: string;
  mvpRankings: { playerId: PlayerId; count: number }[];
  funAwards: FunAwardResult[];
  selectedPlayer: PlayerId | null;
  selectedPlayerStats: PlayerStats | null;
  playerMatches: Match[];
  /** The group's Elo; undefined while loading. */
  elo?: GroupElo;
  seasonsEnabled: boolean;
  /** Which part of Ranking shows: the Elo table, or the period's results with MVP. */
  section: "elo" | "results";
  /** Combos under the results; off when the Temporada section shows them instead. */
  showCombos: boolean;
}

export function GeneralTab({
  matches,
  playerMap,
  allStats,
  period,
  mvpRankings,
  funAwards,
  selectedPlayer,
  selectedPlayerStats,
  playerMatches,
  elo,
  seasonsEnabled,
  section,
  showCombos,
}: GeneralTabProps) {
  const t = useTranslations("stats.general");
  const format = useFormatter();
  const selectedPlayerObj = selectedPlayer
    ? playerMap.get(selectedPlayer)
    : null;

  // Not a ranking: no positions and no score, so it never competes with
  // «Nivel Elo». Win rate is a plain fact of the period.
  const renderResults = () => (
    <div className="space-y-2">
      {allStats.map(({ player, stats }) => (
        <RankingRow
          key={player.id}
          player={player}
          detail={
            <>
              <span className="truncate">
                {t("record", { wins: stats.wins, losses: stats.losses, matches: stats.matches })}
              </span>
              <RecentFormDots playerId={player.id} matches={matches} />
            </>
          }
          figure={
            <>
              <span className="block text-base font-semibold tabular-nums">
                <span className="sr-only">
                  {t("winRate", { percent: Math.round(stats.winRate * 100) })}
                </span>
                <span aria-hidden="true">
                  {format.number(stats.winRate, { style: "percent" })}
                </span>
              </span>
              {stats.currentStreak !== 0 && (
                <span
                  className={`block whitespace-nowrap text-xs tabular-nums ${
                    stats.currentStreak > 0 ? "text-primary" : "text-destructive"
                  }`}
                >
                  <span className="sr-only">
                    {t("streak", {
                      count: Math.abs(stats.currentStreak),
                      result: stats.currentStreak > 0 ? "win" : "loss",
                    })}
                  </span>
                  <span aria-hidden="true">
                    {stats.currentStreak > 0 ? "🔥" : "💀"}{" "}
                    {Math.abs(stats.currentStreak)}
                  </span>
                </span>
              )}
            </>
          }
        />
      ))}
    </div>
  );

  return (
    <div className="space-y-10">
      {/* Personal stats when filtered */}
      {section === "results" && selectedPlayer && selectedPlayerStats && selectedPlayerObj && (
        <Card>
          <CardContent className="p-4">
            <PlayerLink player={selectedPlayerObj} className="mb-3 w-full gap-3">
              <PlayerAvatar emoji={selectedPlayerObj.emoji} size="md" />
              <div>
                <p className="font-medium underline-offset-2 group-hover/player:underline">{selectedPlayerObj.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t("personalStats")}
                </p>
              </div>
            </PlayerLink>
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

      {/* The group's one ranking; always all history. */}
      {section === "elo" && (elo ? (
        <EloRanking
          elo={elo}
          playerMap={playerMap}
          selectedPlayer={selectedPlayer}
          seasonsEnabled={seasonsEnabled}
        />
      ) : (
        <div className="min-h-60"><LoadingStatus label={t("loadingElo")} /></div>
      ))}

      {section === "results" && (<>

      {/* Results of the period OR the selected player's matches */}
      {selectedPlayer ? (
        <div>
          <h2 className="mb-3 px-1 text-2xl">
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
        <section aria-labelledby="results-title">
          <h2
            id="results-title"
            className="mb-1 px-1 text-2xl"
          >
            {t("results")}
          </h2>
          <p className="mb-3 px-1 text-[13px] leading-relaxed text-muted-foreground">
            {t("resultsIntro", { period })}
          </p>
          {allStats.length > 0 ? (
            renderResults()
          ) : (
            <p className="text-sm text-muted-foreground">{t("noResults")}</p>
          )}
        </section>
      )}

      <div className="space-y-3">
      {/* MVP Rankings */}
      {mvpRankings.length > 0 && (
        <details className="group/mvp rounded-[18px] border-[3px] border-line bg-card shadow-print">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-[15px] p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[10px] text-xl bg-sun">🏆</span>
            <h2 className="text-base font-extrabold [font-stretch:100%] tracking-normal">MVP</h2>
            <ChevronDown
              aria-hidden="true"
              className="ml-auto size-5 shrink-0 transition-transform group-open/mvp:rotate-180"
            />
          </summary>
          <div className="space-y-2 border-t-2 border-dashed p-3">
            {mvpRankings.slice(0, 3).map((mvp, i) => {
              const p = playerMap.get(mvp.playerId);
              if (!p) return null;
              return (
                <Card key={mvp.playerId} className="border-2 shadow-none!">
                  <CardContent className="p-3 flex items-center gap-3">
                    <span className="text-lg font-heading font-bold w-6 text-center text-muted-foreground">
                      {i + 1}
                    </span>
                    <PlayerLink player={p} className="flex-1 gap-3">
                      <PlayerAvatar emoji={p.emoji} size="sm" />
                      <span className="truncate text-sm font-medium underline-offset-2 group-hover/player:underline">{p.name}</span>
                    </PlayerLink>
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

      {showCombos && (
        <CombosSection
          awards={funAwards}
          playerMap={playerMap}
          selectedPlayer={selectedPlayer}
        />
      )}
      </div>
      </>)}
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
  const t = useTranslations("stats.general");
  const form = useMemo(
    () => getRecentForm(playerId, matches),
    [playerId, matches],
  );
  if (form.length === 0) return null;
  const results = form.map((result) => t("recentResult", { result: result === "W" ? "win" : "loss" }));
  return (
    <>
      <span className="sr-only">{t("recentForm", { results: results.join(", ") })}</span>
      <span aria-hidden="true" className="flex shrink-0 gap-0.5">
        {form.map((result, i) => (
          <span
            key={i}
            className={`size-1.5 rounded-full ${
              result === "W" ? "bg-primary" : "bg-destructive"
            }`}
          />
        ))}
      </span>
    </>
  );
}
