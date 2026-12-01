"use client";

import { useMemo } from "react";
import {
  ELO_COPY,
  describeEloChange,
  getMatchRatingSummary,
  provisionalChangeNote,
} from "@padelaso/domain/elo-display";
import type { RatingEvent } from "@padelaso/domain/elo";
import type { Match, Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { EloChange } from "./elo-change";
import { EloHelp } from "./elo-help";
import { DELETED_PLAYER_LABEL } from "@/lib/match-team";

const percent = (value: number) => `${Math.round(value * 100)} %`;

/**
 * Match detail: season points and «Variación de Elo» per player, why the
 * ratings moved and what was expected (plans/seasons-elo-ux.md §4.12).
 */
export function MatchRatingChanges({
  match,
  events,
  playerMap,
  seasonsEnabled,
}: {
  match: Match;
  /** The group's rating history, from useGroupElo. */
  events: readonly RatingEvent[];
  playerMap: Map<PlayerId, Player>;
  seasonsEnabled: boolean;
}) {
  const summary = useMemo(() => getMatchRatingSummary(events, match.id), [events, match.id]);
  const roster = [...match.team1, ...match.team2];
  const changes = summary
    ? [...summary.changes].sort((a, b) => roster.indexOf(a.playerId) - roster.indexOf(b.playerId))
    : [];
  const name = (id: PlayerId) => playerMap.get(id)?.name ?? DELETED_PLAYER_LABEL;
  const teamName = (team: 1 | 2) => (team === 1 ? match.team1 : match.team2).map(name).join(" y ");

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
            {seasonsEnabled ? "Puntos y nivel Elo" : "Nivel Elo"}
          </h2>
          <EloHelp seasonsEnabled={seasonsEnabled} />
        </div>

        {!summary ? (
          <p className="text-sm text-muted-foreground">{ELO_COPY.notCounted}</p>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="pb-1 text-left font-normal">Jugador</th>
                  {seasonsEnabled && (
                    <th scope="col" className="pb-1 text-right font-normal">Puntos</th>
                  )}
                  <th scope="col" className="pb-1 text-right font-normal">Nivel Elo</th>
                  <th scope="col" className="pb-1 text-right font-normal">Variación</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((change) => {
                  const player = playerMap.get(change.playerId);
                  return (
                    <tr key={change.playerId} className="border-t border-border">
                      <th scope="row" className="py-2 text-left font-normal">
                        <span className="flex min-w-0 items-center gap-2">
                          {player ? (
                            <PlayerAvatar emoji={player.emoji} size="sm" />
                          ) : (
                            <DeletedPlayerAvatar size="sm" />
                          )}
                          <span className="min-w-0">
                            <span className="block truncate">{name(change.playerId)}</span>
                            {change.provisional && (
                              <span className="block text-xs text-muted-foreground">En calibración</span>
                            )}
                          </span>
                        </span>
                      </th>
                      {seasonsEnabled && (
                        <td className="py-2 text-right tabular-nums">+{change.points}</td>
                      )}
                      <td className="py-2 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        <span className="sr-only">De {change.before} a {change.after}</span>
                        <span aria-hidden="true">{change.before} → {change.after}</span>
                      </td>
                      <td className="py-2 text-right font-medium">
                        <EloChange change={change.change} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {summary.anyProvisional ? (
              // No reliable forecast while someone calibrates: explain the
              // larger moves instead of who was favourite.
              <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                <p>{ELO_COPY.noForecast}</p>
                {changes
                  .filter((change) => change.provisional && change.change !== 0)
                  .map((change) => (
                    <p key={change.playerId}>{provisionalChangeNote(name(change.playerId))}</p>
                  ))}
              </div>
            ) : (
              <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                <ul className="space-y-1">
                  {summary.teams.map((team) => (
                    <li key={team.team}>
                      <span className="text-foreground">{teamName(team.team)}:</span>{" "}
                      {describeEloChange(team.reason)}
                    </li>
                  ))}
                </ul>
                <p>
                  Resultado esperado antes del partido:{" "}
                  {summary.teams.map((team) => `${teamName(team.team)} ${percent(team.expected)}`).join(" · ")}.{" "}
                  {ELO_COPY.expected}
                </p>
              </div>
            )}

            <p className="border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">
              {seasonsEnabled && "Los puntos de temporada premian jugar: siempre suman. "}
              El nivel Elo estima cómo juegas: sube o baja según el resultado.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
