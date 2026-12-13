"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { getMatchRatingSummary, matchRatingTitle, matchRatingView } from "@padelaso/domain/elo-display";
import type { RatingEvent } from "@padelaso/domain/elo";
import { correctedOnLabel } from "@padelaso/domain/season-copy";
import type { Match, Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { EloChange } from "./elo-change";
import { EloHelp } from "./elo-help";
import { useMessage } from "@/i18n/message";

/**
 * Match detail: season points and «Variación de Elo» per player, why the
 * ratings moved and what was expected (plans/seasons-elo-ux.md §4.12).
 */
export function MatchRatingChanges({
  match,
  events,
  playerMap,
  seasonsEnabled,
  timeZone,
}: {
  match: Match;
  /** The group's rating history, from useGroupElo. */
  events: readonly RatingEvent[];
  playerMap: Map<PlayerId, Player>;
  seasonsEnabled: boolean;
  /** The group's timezone, for the correction date. */
  timeZone: string;
}) {
  const t = useTranslations("elo.changes");
  const elo = useTranslations("elo");
  const common = useTranslations("common");
  const m = useMessage();
  const locale = useLocale();
  const summary = useMemo(() => getMatchRatingSummary(events, match.id), [events, match.id]);
  const name = (id: PlayerId) => playerMap.get(id)?.name ?? common("deletedPlayer");
  const view = summary ? matchRatingView(summary, match, name, seasonsEnabled) : null;

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-medium text-muted-foreground">
              {m(matchRatingTitle(seasonsEnabled))}
            </h2>
            {match.resultsCorrectedAt && (
              <p className="text-xs text-muted-foreground">
                {m(correctedOnLabel(match.resultsCorrectedAt, timeZone, locale))}
              </p>
            )}
          </div>
          <EloHelp seasonsEnabled={seasonsEnabled} />
        </div>

        {!view ? (
          <p className="text-sm text-muted-foreground">{elo("notCounted")}</p>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="w-full max-w-0 pb-1 text-left font-normal">{t("player")}</th>
                  {seasonsEnabled && (
                    <th scope="col" className="pb-1 text-right font-normal">{t("points")}</th>
                  )}
                  <th scope="col" className="pb-1 pl-2 text-right font-normal">{t("rating")}</th>
                  <th scope="col" className="pb-1 pl-2 text-right font-normal">{t("change")}</th>
                </tr>
              </thead>
              <tbody>
                {view.changes.map((change) => {
                  const player = playerMap.get(change.playerId);
                  return (
                    <tr key={change.playerId} className="border-t border-border">
                      <th scope="row" className="w-full max-w-0 py-2 text-left font-normal">
                        <span className="flex min-w-0 items-center gap-2">
                          {player ? (
                            <PlayerAvatar emoji={player.emoji} avatarSeed={player.avatarSeed} size="sm" />
                          ) : (
                            <DeletedPlayerAvatar size="sm" />
                          )}
                          <span className="min-w-0">
                            <span className="block truncate">{name(change.playerId)}</span>
                            {change.provisional && (
                              <span className="block text-xs text-muted-foreground">{t("calibrating")}</span>
                            )}
                          </span>
                        </span>
                      </th>
                      {seasonsEnabled && (
                        <td className="py-2 text-right tabular-nums">+{change.points}</td>
                      )}
                      <td className="py-2 pl-2 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        <span className="sr-only">{t("fromTo", { before: String(change.before), after: String(change.after) })}</span>
                        <span aria-hidden="true">{change.before} → {change.after}</span>
                      </td>
                      <td className="py-2 pl-2 text-right font-medium">
                        <EloChange change={change.change} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {view.explanation.kind === "provisional" ? (
              // No reliable forecast while someone calibrates: explain the
              // larger moves instead of who was favourite.
              <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                <p>{m(view.explanation.intro)}</p>
                {view.explanation.notes.map((note) => (
                  <p key={note.playerId}>{m(note.text)}</p>
                ))}
              </div>
            ) : (
              <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                <ul className="space-y-1">
                  {view.explanation.teams.map((team) => (
                    <li key={team.team}>
                      <span className="text-foreground">{m(team.name)}:</span> {m(team.reason)}
                    </li>
                  ))}
                </ul>
                <p>{m(view.explanation.expected)}</p>
              </div>
            )}

            <p className="border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">{m(view.footer)}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
