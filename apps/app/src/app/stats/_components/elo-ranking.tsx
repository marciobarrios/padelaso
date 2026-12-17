"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { GroupElo, PlayerRating } from "@padelaso/domain/elo";
import { calibrationBadge, eloLeaderboard, recentEloByPlayer, shownElo } from "@padelaso/domain/elo-display";
import type { Player, PlayerId } from "@padelaso/domain/types";
import { EloChange } from "@/components/elo/elo-change";
import { EloHelp } from "@/components/elo/elo-help";
import { EloTrendLine } from "@/components/elo/elo-trend";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";
import { RankingRow } from "./ranking-row";

/**
 * «Nivel Elo» on Stats → General (plans/seasons-elo-ux.md §4.10). Always the
 * full history; the player filter only highlights that player's row.
 */
export function EloRanking({
  elo,
  playerMap,
  selectedPlayer,
  seasonsEnabled,
}: {
  elo: GroupElo;
  playerMap: Map<PlayerId, Player>;
  selectedPlayer: PlayerId | null;
  seasonsEnabled: boolean;
}) {
  const t = useTranslations("stats.elo");
  const eloCopy = useTranslations("elo");
  const seasons = useTranslations("seasons");
  const m = useMessage();
  // Per player: the last-10 sparkline and the last match's change.
  const recent = useMemo(() => recentEloByPlayer(elo.events), [elo.events]);

  const table = eloLeaderboard(elo.ratings, (playerId) => playerMap.has(playerId));
  const established = table.filter(({ rank }) => rank !== null);
  const calibrating = table.filter(({ rank }) => rank === null);

  const row = (rating: PlayerRating, rank: number | null) => {
    const player = playerMap.get(rating.playerId)!;
    const { points, change } = recent.get(rating.playerId) ?? {};
    const selected = rating.playerId === selectedPlayer;
    return (
      <RankingRow
        key={rating.playerId}
        player={player}
        rank={{
          shown: rank ?? "—",
          spoken: rank === null ? seasons("noRank") : seasons("rank", { rank, tied: "false" }),
        }}
        className={cn(selected && "border-[3px] shadow-print [&_[data-slot=dialog-trigger]]:hover:bg-ink/5 bg-sun text-ink hover:bg-sun [&_.text-muted-foreground]:text-ink/70")}
        detail={
          <span className="truncate">
            {rating.provisional
              ? m(calibrationBadge(rating.matches))
              : t("matches", { count: rating.matches })}
          </span>
        }
        figure={
          <span className="flex items-center gap-2">
            {points && <EloTrendLine points={points} height={20} className="w-12" />}
            <span>
              <span className="block text-base font-semibold tabular-nums">{shownElo(rating.rating)}</span>
              {change !== undefined && (
                <span className="block text-xs">
                  <EloChange change={change} />
                </span>
              )}
            </span>
          </span>
        }
      />
    );
  };

  return (
    <section aria-labelledby="elo-ranking-title">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2
          id="elo-ranking-title"
          className="px-1 text-2xl"
        >
          {t("title")}
        </h2>
        <EloHelp seasonsEnabled={seasonsEnabled} />
      </div>
      <p className="mb-3 px-1 text-[13px] leading-relaxed text-muted-foreground">{eloCopy("rankingIntro")}</p>
      {table.length === 0 ? (
        <p className="text-sm text-muted-foreground">{eloCopy("noRatedMatches")}</p>
      ) : (
        <div className="space-y-2">
          {established.map(({ rating, rank }) => row(rating, rank))}
          {calibrating.length > 0 && (
            <>
              <h3 className="pt-3 text-xs font-medium text-muted-foreground">
                {t("calibrating")}
              </h3>
              {calibrating.map(({ rating }) => row(rating, null))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
