"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { currentSeasonStandings } from "@padelaso/domain/season-lifecycle";
import { daysLeft, ordinal, seasonName } from "@padelaso/domain/season-copy";
import { getSeasonMatches, seasonKeyOf } from "@padelaso/domain/seasons";
import type { Match, Player } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { useAuth } from "@/components/auth/auth-provider";
import { useMessage } from "@/i18n/message";
import type { Competition } from "@/lib/db-hooks";
import { SeasonChallengeProgress } from "./season-challenge-progress";
import { SeasonPlace } from "./season-place";

/**
 * The Inicio season card (MAR-236 §4.13): the current quarter, days left, the
 * viewer's place and next-position hint, the group's challenge (MAR-778), and a
 * link to the Temporada tab. A viewer with no player in the group sees the top three. Nothing when the
 * group has seasons disabled.
 */
export function HomeSeasonCard({
  competition,
  players,
  matches,
}: {
  competition: Competition;
  players: readonly Player[];
  matches: readonly Match[];
}) {
  const t = useTranslations("seasons");
  const common = useTranslations("common");
  const m = useMessage();
  const { user } = useAuth();
  const current = currentSeasonStandings(competition.seasons, competition.standings);
  if (!current) return null;

  const { season, standings } = current;
  const remaining = daysLeft(season);
  const key = seasonKeyOf(season);
  const nameOf = (playerId: string) => players.find((p) => p.id === playerId)?.name ?? common("deletedPlayer");
  const myPlayerId = user ? players.find((p) => p.userId === user.id)?.id : undefined;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;

  return (
    <Card className="mb-8">
      <CardContent className="space-y-2 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-heading text-[22px] font-extrabold">{m(seasonName(season))}</h2>
          {remaining != null && (
            <span className="shrink-0 rounded-full bg-[#b9c8ff] px-2 py-1 font-mono text-[11px] text-ink tabular-nums">
              {t("home.daysLeftShort", { count: remaining })}
            </span>
          )}
        </div>
        {standings.length === 0 ? (
          <>
            <p className="text-sm">{t("lowData")}</p>
            {/* §4.6: everyone at 0 pts, alphabetical, rank «—». */}
            <ul className="space-y-1">
              {[...players].sort((a, b) => a.name.localeCompare(b.name, "es")).map((player) => (
                <li key={player.id} className="flex items-center gap-2 text-sm tabular-nums">
                  <span className="w-8 text-muted-foreground">
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">{t("noRank")}</span>
                  </span>
                  <PlayerAvatar emoji={player.emoji} size="sm" />
                  <span className="min-w-0 flex-1 truncate font-medium">{player.name}</span>
                  <span>
                    0 <span className="text-xs text-muted-foreground">{t("pointsUnit")}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : myPlayerId ? (
          <p className="text-sm font-medium tabular-nums">
            <span className="mr-2 rounded-full bg-sun px-2 py-1 text-xs font-semibold uppercase text-ink">{t("you")}</span>
            {mine ? (
              <SeasonPlace standing={mine} standings={standings} nameOf={nameOf} />
            ) : (
              <>{t("noRank")} · 0 {t("pointsUnit")}</>
            )}
          </p>
        ) : (
          <ol aria-label={t("home.topThree")} className="space-y-1">
            {standings.slice(0, 3).map((standing) => {
              const player = players.find((p) => p.id === standing.playerId);
              return (
                <li key={standing.playerId} className="flex items-center gap-2 text-sm tabular-nums">
                  <span className="w-8 text-muted-foreground">{m(ordinal(standing.rank))}</span>
                  {player && <PlayerAvatar emoji={player.emoji} size="sm" />}
                  <span className="min-w-0 flex-1 truncate font-medium">{nameOf(standing.playerId)}</span>
                  <span>
                    {standing.points} <span className="text-xs text-muted-foreground">{t("pointsUnit")}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <SeasonChallengeProgress
          className="pt-1"
          challenge={competition.challenges.find((challenge) => challenge.season === key)}
          played={getSeasonMatches(matches, { timeZone: season.timezone, season: key }).length}
        />
        <Link
          href="/stats"
          prefetch={false}
          className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold uppercase text-primary underline-offset-4 hover:underline"
        >
          {t("home.viewStandings")}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </CardContent>
    </Card>
  );
}
