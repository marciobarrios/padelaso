"use client";

import {
  getLocalDate,
  getNextPosition,
  getRankMovement,
  seasonKeyOf,
  type SeasonMatch,
  type SeasonStanding,
  type SeasonStandingsTable,
} from "@padelaso/domain/seasons";
import type { GroupSeason, SeasonOption } from "@padelaso/domain/season-lifecycle";
import type { SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import { PODIUM_MEDALS, RECAP_COPY, correctedAwards, correctedWeeks, seasonRecapLine } from "@padelaso/domain/season-recap";
import type { SeasonAwardType } from "@padelaso/domain/season-awards";
import type { PlayerRating } from "@padelaso/domain/elo";
import type { Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { PlayerCardTrigger } from "@/components/players/player-card-dialog";
import {
  SEASON_COPY,
  correctedLabel,
  correctedOnLabel,
  daysLeft,
  formatLocalDay,
  formatSigned,
  graceBanner,
  nextPositionText,
  ordinal,
  retroactiveLabel,
  seasonName,
  seasonShortName,
} from "@padelaso/domain/season-copy";
import { DELETED_PLAYER_LABEL } from "@/lib/match-team";
import { cn } from "@/lib/utils";
import { HowItWorksSheet } from "./how-it-works-sheet";
import { SeasonSelector, SeasonStatusChip } from "./season-selector";
import { HallOfFameLink, MyAwardProgress, SeasonAwardsSection, SeasonPodiumCard, ShareSeasonButton } from "./season-awards";

function Movement({ delta }: { delta: number | null | undefined }) {
  if (delta == null || delta === 0) return null;
  const places = Math.abs(delta) === 1 ? "puesto" : "puestos";
  return (
    <span
      className={cn("text-xs font-medium tabular-nums", delta > 0 ? "text-primary" : "text-muted-foreground")}
      aria-label={`${delta > 0 ? "Sube" : "Baja"} ${Math.abs(delta)} ${places} en la última jornada`}
    >
      <span aria-hidden="true">{delta > 0 ? "▲" : "▼"}{Math.abs(delta)}</span>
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
  const medal = standing.rank <= 3 ? PODIUM_MEDALS[standing.rank - 1] : null;
  const content = (
    <>
      <span className="flex w-7 flex-col items-center text-center sm:w-8">
        <span className="text-lg font-heading font-bold text-muted-foreground tabular-nums" aria-hidden="true">
          {standing.rank}
        </span>
        <span className="sr-only">Puesto {standing.rank}{shared ? ", empatado" : ""}</span>
        {medal && <span aria-hidden="true" className="text-xs leading-none">{medal}</span>}
      </span>
      {player ? <PlayerAvatar emoji={player.emoji} size="sm" /> : <DeletedPlayerAvatar />}
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{player?.name ?? DELETED_PLAYER_LABEL}</span>
          {isMe && <span className="rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold uppercase text-primary">Tú</span>}
          <Movement delta={movement} />
        </span>
        <span className="block text-xs text-muted-foreground tabular-nums">
          {standing.wins}V {standing.draws}E {standing.losses}D · {standing.matches}{" "}
          {standing.matches === 1 ? "partido" : "partidos"} · {formatSigned(standing.gameDifference)} juegos
          {rating && <> · Nivel Elo {Math.round(rating.rating)}</>}
        </span>
      </span>
      <span className="ml-0.5 shrink-0 text-right text-base font-semibold tabular-nums">
        {standing.points} <span className="text-xs font-normal text-muted-foreground">pts</span>
      </span>
    </>
  );
  const grid = "grid w-full grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-2.5 p-3 sm:gap-x-3";
  return (
    <li>
      <Card
        className={cn(
          medal && "bg-primary/[0.04]",
          (isMe || highlighted) && "ring-2 ring-primary",
        )}
      >
        <CardContent className="p-0">
          {player ? (
            <PlayerCardTrigger player={player} className={grid}>{content}</PlayerCardTrigger>
          ) : (
            <div className={grid}>{content}</div>
          )}
          {tiebreak && (
            // Outside the row's button: tapping it explains the tie-break.
            <div className="-mt-2 flex justify-end px-3 pb-1">
              <HowItWorksSheet section="points" label="Por qué decide el desempate">
                desempate
              </HowItWorksSheet>
            </div>
          )}
        </CardContent>
      </Card>
    </li>
  );
}

/**
 * The Temporada tab (MAR-236 §4): selector, season card, podium, the viewer's
 * place, the standings and the season's awards. `options` come from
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
  snapshots,
  ratings,
  playerMap,
  seasonMatches,
  onSelectSeason,
  myPlayerId,
  highlightedPlayerId,
}: {
  groupId: string;
  options: SeasonOption[];
  season: GroupSeason;
  tables: readonly SeasonStandingsTable[];
  /** The selected season's stored awards (live until it closes). */
  awards: readonly StoredSeasonAward[];
  /** The selected season's snapshot versions, oldest first (closed seasons only). */
  snapshots: readonly SeasonSnapshot[];
  ratings: readonly PlayerRating[];
  playerMap: Map<PlayerId, Player>;
  seasonMatches: readonly SeasonMatch[];
  onSelectSeason: (seasonId: string) => void;
  myPlayerId: PlayerId | null;
  highlightedPlayerId: PlayerId | null;
}) {
  const key = seasonKeyOf(season);
  const closed = season.status === "closed";
  // A closed season shows its finalized result: the latest snapshot version.
  const first = snapshots[0];
  const final = closed ? snapshots.at(-1) : undefined;
  const standings = final ? final.standings.standings : tables.find((table) => table.season === key)?.standings ?? [];
  const seasonAwards = final ? final.awards : awards;
  // «Corregido el …» on what a correction changed, dated by the version that last changed it.
  const corrections = final ? correctedAwards(snapshots) : new Map<SeasonAwardType, string>();
  const correctedNotes = new Map([...corrections].map(([type, at]) => [type, correctedOnLabel(at, season.timezone)]));
  const correctedWeekNotes = new Map(
    [...(final ? correctedWeeks(snapshots) : [])].map(([week, at]) => [week, correctedOnLabel(at, season.timezone)]),
  );
  const podiumCorrectedAt = [corrections.get("champion"), corrections.get("podium")]
    .filter((at): at is string => at !== undefined)
    .sort()
    .at(-1);
  const retroactiveNote = final && first?.kind === "retroactive" ? retroactiveLabel(first.takenAt, season.timezone) : null;
  const podiumNotes = [
    retroactiveNote,
    podiumCorrectedAt ? correctedOnLabel(podiumCorrectedAt, season.timezone) : null,
  ].filter((note): note is string => note !== null);
  const ratingMap = new Map(ratings.map((rating) => [rating.playerId, rating]));
  // Players the stored table leaves out (deleted, MAR-257) are left out of the
  // replay too, so movement matches the ranks shown.
  const listed = new Set(standings.map((standing) => standing.playerId));
  const deletedPlayers = new Map(
    seasonMatches.flatMap((match) => [...match.team1, ...match.team2])
      .filter((playerId) => !listed.has(playerId))
      .map((playerId) => [playerId, season.startsAt]),
  );
  const movement = getRankMovement(seasonMatches, { timeZone: season.timezone, season: key, deletedPlayers });
  const nameOf = (playerId: string) => playerMap.get(playerId)?.name ?? DELETED_PLAYER_LABEL;
  const closing = options.find((option) => option.season.status === "closing")?.season;
  const remaining = season.status === "active" ? daysLeft(season) : null;
  const mine = myPlayerId ? standings.find((standing) => standing.playerId === myPlayerId) : undefined;
  const myHint = mine && season.status !== "closed" ? getNextPosition(standings, mine.playerId) : null;

  return (
    <div className="space-y-4">
      <SeasonSelector options={options} selectedId={season.id} onSelect={onSelectSeason} />

      {closing && (season.status === "active" || season.id === closing.id) && (
        <div role="note" className="rounded-2xl border border-border bg-muted/40 p-3 text-sm">
          <p>{graceBanner(closing)}</p>
          {season.id !== closing.id && options.some((option) => option.selectable && option.season.id === closing.id) && (
            <button
              type="button"
              className="mt-1 min-h-11 font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => onSelectSeason(closing.id)}
            >
              Ver {seasonShortName(closing)}
            </button>
          )}
        </div>
      )}

      <Card>
        <CardContent className="space-y-1 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-lg font-bold">{seasonName(season)}</h2>
            <SeasonStatusChip season={season} />
          </div>
          <p className="text-xs text-muted-foreground">
            Del {formatLocalDay(season.startsOn)} al {formatLocalDay(season.endsOn)}
            {remaining != null && <> · Quedan {remaining} {remaining === 1 ? "día" : "días"}</>}
          </p>
          {correctedLabel(season) && <p className="text-xs text-muted-foreground">{correctedLabel(season)}</p>}
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm">{SEASON_COPY.pointsShort}</p>
            <HowItWorksSheet section="points" label="Cómo funcionan los puntos de temporada" />
          </div>
        </CardContent>
      </Card>

      {closed && !final && standings.length > 0 && (
        <p role="note" className="rounded-2xl bg-muted/40 p-3 text-sm">
          {RECAP_COPY.notFinalYet}
        </p>
      )}
      {(final || (season.status === "closing" && standings.length > 0)) && (
        <SeasonPodiumCard
          season={season}
          standings={standings}
          awards={seasonAwards}
          nameOf={nameOf}
          recap={final ? seasonRecapLine(seasonMatches.length, standings.length) : undefined}
          notes={podiumNotes}
          share={final ? <ShareSeasonButton groupId={groupId} season={season} /> : undefined}
        />
      )}

      {mine && (
        <Card className="ring-2 ring-primary">
          <CardContent className="p-4">
            <p className="text-sm font-medium tabular-nums">
              <span className="mr-2 rounded-full bg-primary/15 px-1.5 text-xs font-semibold uppercase text-primary">Tú</span>
              {ordinal(mine.rank)} · {mine.points} pts
              {myHint && <> · {nextPositionText(myHint, nameOf)}</>}
            </p>
            {myHint?.kind === "gap" && myHint.points <= 3 && (
              <p className="mt-1 text-xs text-muted-foreground">{SEASON_COPY.oneWinGap}</p>
            )}
            {!closed && <MyAwardProgress standing={mine} />}
          </CardContent>
        </Card>
      )}

      {standings.length === 0 ? (
        <EmptySeason players={[...playerMap.values()]} />
      ) : (
        <section aria-labelledby="season-standings-title">
          <h3
            id="season-standings-title"
            className="mb-3 text-sm font-medium uppercase tracking-wider text-muted-foreground"
          >
            {season.status === "closing" ? "Podio provisional y clasificación" : final ? "Clasificación final" : "Clasificación de la temporada"}
          </h3>
          <ol className="space-y-2">
            {standings.map((standing, index) => {
              // Rows are in rank order: a shared rank repeats on a neighbour, and
              // the last row ranked higher is the nearest higher rank.
              const shared =
                standings[index - 1]?.rank === standing.rank || standings[index + 1]?.rank === standing.rank;
              const higher = standings.slice(0, index).findLast((other) => other.rank < standing.rank);
              return (
                <StandingRow
                  key={standing.playerId}
                  standing={standing}
                  player={playerMap.get(standing.playerId)}
                  shared={shared}
                  tiebreak={higher?.points === standing.points}
                  rating={ratingMap.get(standing.playerId)}
                  movement={movement.get(standing.playerId)}
                  isMe={standing.playerId === myPlayerId}
                  highlighted={standing.playerId === highlightedPlayerId}
                />
              );
            })}
          </ol>
        </section>
      )}

      {standings.length > 0 && (!closed || final) && (
        <SeasonAwardsSection
          season={season}
          awards={seasonAwards}
          nameOf={nameOf}
          today={getLocalDate(new Date(), season.timezone)}
          correctedNotes={correctedNotes}
          correctedWeekNotes={correctedWeekNotes}
          retroactiveNote={retroactiveNote}
        />
      )}

      <HallOfFameLink />
    </div>
  );
}

/** `low.data`: everyone at 0 pts, alphabetical, rank «—». */
function EmptySeason({ players }: { players: Player[] }) {
  const sorted = [...players].sort((a, b) => a.name.localeCompare(b.name, "es"));
  return (
    <div className="space-y-3">
      <p className="rounded-2xl bg-muted/40 p-4 text-center text-sm">{SEASON_COPY.lowData}</p>
      <ul className="space-y-2">
        {sorted.map((player) => (
          <li key={player.id}>
            <Card>
              <CardContent className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-2.5 p-3">
                <span className="w-7 text-center text-lg font-heading font-bold text-muted-foreground" aria-label="Sin puesto">—</span>
                <PlayerAvatar emoji={player.emoji} size="sm" />
                <span className="truncate text-sm font-medium">{player.name}</span>
                <span className="text-base font-semibold tabular-nums">
                  0 <span className="text-xs font-normal text-muted-foreground">pts</span>
                </span>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

