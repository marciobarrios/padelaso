"use client";

import { useMemo, type ReactNode } from "react";
import { Info } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { getMatchRatingSummary, matchRatingTitle, matchRatingView } from "@padelaso/domain/elo-display";
import type { RatingEvent } from "@padelaso/domain/elo";
import { correctedOnLabel } from "@padelaso/domain/season-copy";
import type { Match, Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DetailLink } from "@/components/layout/detail-link";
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
    <section>
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h2 className="text-2xl">{m(matchRatingTitle(seasonsEnabled))}</h2>
          {match.resultsCorrectedAt && (
            <p className="text-xs text-muted-foreground">
              {m(correctedOnLabel(match.resultsCorrectedAt, timeZone, locale))}
            </p>
          )}
        </div>
        <EloHelp seasonsEnabled={seasonsEnabled} />
      </div>

      {!view ? (
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{elo("notCounted")}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="gap-0">
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="uppercase border-b-2 border-dashed text-[10.5px] text-muted-foreground">
                    <th scope="col" className="w-full max-w-0 py-2.5 pl-3 text-left font-normal">{t("player")}</th>
                    {seasonsEnabled && (
                      <th scope="col" className="py-2.5 pl-2 text-right font-normal">{t("points")}</th>
                    )}
                    <th scope="col" className="py-2.5 pl-2 text-right font-normal">{t("rating")}</th>
                    <th scope="col" className="py-2.5 pl-2 pr-3 text-right font-normal">{t("change")}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.changes.map((change, index) => {
                    const player = playerMap.get(change.playerId);
                    return (
                      <tr key={change.playerId} className={index > 0 ? "border-t-2 border-border" : undefined}>
                        <th scope="row" className="w-full max-w-0 py-2 pl-3 text-left font-bold">
                          <PlayerCell id={player ? change.playerId : null}>
                            {player ? (
                              <PlayerAvatar emoji={player.emoji} size="sm" />
                            ) : (
                              <DeletedPlayerAvatar size="sm" />
                            )}
                            <span className="min-w-0">
                              <span className="block truncate group-hover/player:underline">{name(change.playerId)}</span>
                              {change.provisional && (
                                <span className="block text-xs font-medium text-muted-foreground">{t("calibrating")}</span>
                              )}
                            </span>
                          </PlayerCell>
                        </th>
                        {seasonsEnabled && (
                          <td className="py-2 pl-2 text-right text-[15px] font-extrabold tabular-nums">+{change.points}</td>
                        )}
                        <td className="py-2 pl-2 text-right font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          <span className="sr-only">{t("fromTo", { before: String(change.before), after: String(change.after) })}</span>
                          <span aria-hidden="true">{change.before} → {change.after}</span>
                        </td>
                        <td className="py-2 pl-2 pr-3 text-right">
                          <EloChange change={change.change} pill />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {view.explanation.kind === "provisional" ? (
                // No reliable forecast while someone calibrates: explain the
                // larger moves instead of who was favourite.
                <div className="space-y-2 border-t-2 border-dashed px-3.5 py-3 text-[13px] leading-relaxed text-muted-foreground">
                  <p>{m(view.explanation.intro)}</p>
                  {view.explanation.notes.map((note) => (
                    <p key={note.playerId}>{m(note.text)}</p>
                  ))}
                </div>
              ) : (
                <div className="space-y-2 border-t-2 border-dashed px-3.5 py-3 text-[13px] leading-relaxed text-muted-foreground">
                  <ul className="space-y-2">
                    {view.explanation.teams.map((team) => (
                      <li key={team.team}>
                        <span className="font-bold text-foreground">{m(team.name)}:</span> {m(team.reason)}
                      </li>
                    ))}
                  </ul>
                  <p>{m(view.explanation.expected)}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <p className="mt-3 flex items-start gap-2 px-1 text-[13px] leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
            <span>{m(view.footer)}</span>
          </p>
        </>
      )}
    </section>
  );
}

/** A player's name in the table opens their profile; a deleted player stays plain. */
function PlayerCell({ id, children }: { id: PlayerId | null; children: ReactNode }) {
  const className = "flex min-w-0 items-center gap-2";
  if (!id) return <span className={className}>{children}</span>;
  return (
    <DetailLink href={`/players/${id}`} className={`group/player rounded-lg ${className}`}>
      {children}
    </DetailLink>
  );
}
