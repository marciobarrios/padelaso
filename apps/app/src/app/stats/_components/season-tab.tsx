"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  getLocalDate,
  getNextPosition,
  getStandingsMovement,
  seasonKeyOf,
  seasonStandingRows,
  type SeasonMatch,
  type SeasonStanding,
  type SeasonStandingsTable,
} from "@padelaso/domain/seasons";
import { seasonResult, type GroupSeason, type SeasonOption } from "@padelaso/domain/season-lifecycle";
import type { SeasonChallenge } from "@padelaso/domain/season-challenge";
import type { SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import { PODIUM_MEDALS, seasonAwardNotes, seasonRecapLine } from "@padelaso/domain/season-recap";
import type { PlayerRating } from "@padelaso/domain/elo";
import type { Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import {
  correctedLabel,
  daysLeft,
  formatLocalDay,
  graceBanner,
  rankMovementCopy,
  seasonName,
  seasonShortName,
  standingRecordLine,
  standingsHeading,
} from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";
import { SeasonChallengeProgress } from "@/components/season/season-challenge-progress";
import { SeasonPlace } from "@/components/season/season-place";
import { cn } from "@/lib/utils";
import { HowItWorksSheet } from "./how-it-works-sheet";
import { isSampleGroup } from "@padelaso/domain/groups";
import { ShareSeasonImageButton } from "./share-season-image";
import { RankingRow } from "./ranking-row";
import { SeasonSteps, SeasonStatusChip } from "./season-selector";
import { HallOfFameLink, MyAwardProgress, SeasonAwardsSection, SeasonPodiumCard, ShareSeasonButton } from "./season-awards";

function Movement({ delta }: { delta: number | null | undefined }) {
  const m = useMessage();
  const moved = rankMovementCopy(delta);
  if (!moved) return null;
  return (
    <span
      className={cn("text-xs font-medium tabular-nums", moved.up ? "text-primary" : "text-muted-foreground")}
      aria-label={m(moved.spoken)}
    >
      <span aria-hidden="true">{moved.text}</span>
    </span>
  );
}

function StandingRow({
  standing,
  player,
  shared,
  tiebreak,
  rating,
  movement,
  isMe,
  highlighted,
}: {
  standing: SeasonStanding;
  player: Player | undefined;
  shared: boolean;
  tiebreak: boolean;
  rating: PlayerRating | undefined;
  movement: number | null | undefined;
  isMe: boolean;
  highlighted: boolean;
}) {
  const t = useTranslations("seasons");
  const m = useMessage();
  const medal = standing.rank <= 3 ? PODIUM_MEDALS[standing.rank - 1] : null;
  return (
    <li>
      <RankingRow
        player={player}
        rank={{ shown: standing.rank, spoken: t("rank", { rank: standing.rank, tied: String(shared) }), medal }}
        className={cn(medal && "bg-podium", (isMe || highlighted) && "border-[3px] shadow-print bg-sun text-ink hover:bg-sun [&_.text-muted-foreground]:text-ink/70")}
        badges={
          <>
            {isMe && <span className="rounded-full bg-ink px-1.5 text-[10px] font-semibold uppercase text-sun">{t("you")}</span>}
            <Movement delta={movement} />
            {/* Above the row's stretched profile link, so it opens the explanation instead. */}
            {tiebreak && (
              <span className="relative z-10 -my-3">
                <HowItWorksSheet section="points" label={t("tiebreakHelp")}>
                  {t("tiebreak")}
                </HowItWorksSheet>
              </span>
            )}
          </>
        }
        detail={<span>{m(standingRecordLine(standing, rating?.rating))}</span>}
        figure={<Points points={standing.points} />}
      />
    </li>
  );
}

function Points({ points }: { points: number }) {
  const t = useTranslations("seasons");
  return (
    <span className="text-base font-semibold tabular-nums">
      {points} <span className="text-xs font-normal text-muted-foreground">{t("pointsUnit")}</span>
    </span>
  );
}

/**
 * The Temporada tab (MAR-236 §4): selector, season card, podium, the viewer's
 * place, the standings, the season's awards and the period's Combos. `options` come from
 * buildSeasonOptions; `seasonMatches` are the selected season's counted
 * matches (for rank movement and the recap). A closed season renders from its
 * latest snapshot (MAR-240): final table, champion, podium and trophies.
 */
export function SeasonTab({
  groupId,
  options,
  season,
  tables,
  awards,
  challenge,
  snapshots,
  ratings,
  playerMap,
  seasonMatches,
  onSelectSeason,
  myPlayerId,
  highlightedPlayerId,
  combos,
  combosPreview,
}: {
  groupId: string;
  options: SeasonOption[];
  season: GroupSeason;
  tables: readonly SeasonStandingsTable[];
  /** The selected season's stored awards (live until it closes). */
  awards: readonly StoredSeasonAward[];
  /** The selected season's shared goal (MAR-778); seasons that ended before challenges existed have none. */
  challenge?: SeasonChallenge;
  /** The selected season's snapshot versions, oldest first (closed seasons only). */
  snapshots: readonly SeasonSnapshot[];
  ratings: readonly PlayerRating[];
  playerMap: Map<PlayerId, Player>;
  seasonMatches: readonly SeasonMatch[];
  onSelectSeason: (seasonId: string) => void;
  myPlayerId: PlayerId | null;
  highlightedPlayerId: PlayerId | null;
  /** The period's Combos, after the season's own awards. */
  combos?: ReactNode;
  /** The season's top combos, under the viewer's place. */
  combosPreview?: ReactNode;
}) {
  const t = useTranslations("seasons");
  const awardsCopy = useTranslations("awards");
  const common = useTranslations("common");
  const m = useMessage();
  const locale = useLocale();
  const key = seasonKeyOf(season);
  const closed = season.status === "closed";
  // A closed season shows its finalized result: the latest snapshot version.
  const { standings, final } = seasonResult(season, tables, snapshots);
  const seasonAwards = final ? final.awards : awards;
  // «Corregido el …» on what a correction changed, dated by the version that last changed it.
  const { correctedNotes, correctedWeekNotes, retroactiveNote, podiumNotes } = seasonAwardNotes(
    snapshots,
    Boolean(final),
    season.timezone,
    locale,
  );
  const ratingMap = new Map(ratings.map((rating) => [rating.playerId, rating]));
  const movement = getStandingsMovement(seasonMatches, standings, {
    timeZone: season.timezone,
    season: key,
    startsAt: season.startsAt,
  });
  const nameOf = (playerId: string) => playerMap.get(playerId)?.name ?? common("deletedPlayer");
  const corrected = correctedLabel(season, locale);
  const closing = options.find((option) => option.season.status === "closing")?.season;
  const remaining = season.status === "active" ? daysLeft(season) : null;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;
  const myHint = mine && season.status !== "closed" ? getNextPosition(standings, mine.playerId) : null;

  return (
    <div className="space-y-4">

      {closing && (season.status === "active" || season.id === closing.id) && (
        <div role="note" className="rounded-2xl border border-border bg-muted/40 p-3 text-sm">
          <p>{m(graceBanner(closing, locale))}</p>
          {season.id !== closing.id && options.some((option) => option.selectable && option.season.id === closing.id) && (
            <button
              type="button"
              className="mt-1 min-h-11 font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => onSelectSeason(closing.id)}
            >
              {t("viewSeason", { season: m(seasonShortName(closing)) })}
            </button>
          )}
        </div>
      )}

      <Card>
        <CardContent className="space-y-1 pt-2 pr-1.5 pb-1 pl-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-[22px]">{m(seasonName(season))}</h2>
            <SeasonSteps options={options} selectedId={season.id} onSelect={onSelectSeason} />
          </div>
          <div className="pb-1">
            <SeasonStatusChip season={season} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("dates", { start: formatLocalDay(season.startsOn, locale), end: formatLocalDay(season.endsOn, locale) })}
            {remaining != null && <> · {t("daysLeft", { count: remaining })}</>}
          </p>
          {corrected && <p className="text-xs text-muted-foreground">{m(corrected)}</p>}
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm">{t("pointsShort")}</p>
            <HowItWorksSheet section="points" label={t("pointsHelp")} />
          </div>
          <SeasonChallengeProgress className="pr-2.5 pb-3" challenge={challenge} played={seasonMatches.length} />
        </CardContent>
      </Card>

      {closed && !final && standings.length > 0 && (
        <p role="note" className="rounded-2xl bg-muted/40 p-3 text-sm">
          {awardsCopy("notFinalYet")}
        </p>
      )}
      {(final || (season.status === "closing" && standings.length > 0)) && (
        <SeasonPodiumCard
          season={season}
          standings={standings}
          awards={seasonAwards}
          nameOf={nameOf}
          recap={final ? m(seasonRecapLine(seasonMatches.length, standings.length)) : undefined}
          notes={podiumNotes}
          share={
            final && !isSampleGroup(groupId) ? (
              <div className="grid gap-2">
                <ShareSeasonImageButton key={`${groupId}:${key}`} groupId={groupId} season={key} />
                <ShareSeasonButton groupId={groupId} season={season} />
              </div>
            ) : undefined
          }
        />
      )}

      {mine && (
        <Card className="bg-sun text-ink hover:bg-sun [&_.text-muted-foreground]:text-ink/70">
          <CardContent className="p-4">
            <p className="text-sm font-medium tabular-nums">
              <span className="mr-2 rounded-full bg-ink px-2 py-1 text-xs font-semibold uppercase text-sun">{t("you")}</span>
              <SeasonPlace standing={mine} standings={standings} nameOf={nameOf} hint={!closed} />
            </p>
            {myHint?.kind === "gap" && myHint.points <= 3 && (
              <p className="mt-1 text-xs text-muted-foreground">{t("oneWinGap")}</p>
            )}
            {!closed && <MyAwardProgress standing={mine} />}
          </CardContent>
        </Card>
      )}

      {combosPreview}

      {standings.length === 0 ? (
        <EmptySeason players={[...playerMap.values()]} />
      ) : (
        <section aria-labelledby="season-standings-title" className="pt-6">
          <h3
            id="season-standings-title"
            className="mb-3 px-1 text-2xl"
          >
            {m(standingsHeading(season.status, Boolean(final)))}
          </h3>
          <ol className="space-y-2">
            {seasonStandingRows(standings).map(({ standing, shared, tiebreak }) => (
              <StandingRow
                key={standing.playerId}
                standing={standing}
                player={playerMap.get(standing.playerId)}
                shared={shared}
                tiebreak={tiebreak}
                rating={ratingMap.get(standing.playerId)}
                movement={movement.get(standing.playerId)}
                isMe={standing.playerId === myPlayerId}
                highlighted={standing.playerId === highlightedPlayerId}
              />
            ))}
          </ol>
        </section>
      )}

      {standings.length > 0 && (!closed || final) && (
        <SeasonAwardsSection
          season={season}
          awards={seasonAwards}
          hasChallenge={Boolean(challenge)}
          nameOf={nameOf}
          today={getLocalDate(new Date(), season.timezone)}
          correctedNotes={correctedNotes}
          correctedWeekNotes={correctedWeekNotes}
          retroactiveNote={retroactiveNote}
        />
      )}

      {combos}

      <HallOfFameLink />
    </div>
  );
}

/** `low.data`: everyone at 0 pts, alphabetical, rank «—». */
function EmptySeason({ players }: { players: Player[] }) {
  const t = useTranslations("seasons");
  const sorted = [...players].sort((a, b) => a.name.localeCompare(b.name, "es"));
  return (
    <div className="space-y-3">
      <p className="rounded-2xl bg-muted/40 p-4 text-center text-sm">{t("lowData")}</p>
      <ul className="space-y-2">
        {sorted.map((player) => (
          <li key={player.id}>
            <RankingRow player={player} rank={{ shown: "—", spoken: t("noRank") }} figure={<Points points={0} />} />
          </li>
        ))}
      </ul>
    </div>
  );
}

