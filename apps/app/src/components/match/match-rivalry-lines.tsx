"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { pickRivalryMoments, rivalryLine, rivalryMomentForMatch, RIVALRY_MOMENT_EMOJI } from "@padelaso/domain/stats";
import type { Match, Player, PlayerId } from "@padelaso/domain/types";
import { useMessage } from "@/i18n/message";

/** At most this many lines, so the match detail doesn't fill up. */
const MAX_LINES = 2;

/**
 * Match detail: what the match did to the players' named rivalries (MAR-485),
 * «¡Venganza!», «Nueva bestia negra»… The viewer's own first, said to them.
 * Nothing for a live or drawn match, or when no named rivalry changed.
 */
export function MatchRivalryLines({
  match,
  matches,
  players,
  viewerPlayerId,
}: {
  match: Match;
  /** The group's matches: only those played before `match` count. */
  matches: readonly Match[];
  players: readonly Player[];
  viewerPlayerId: PlayerId | null;
}) {
  const common = useTranslations("common");
  const m = useMessage();
  const moments = useMemo(
    () => pickRivalryMoments(rivalryMomentForMatch(match, matches, players), viewerPlayerId, MAX_LINES),
    [match, matches, players, viewerPlayerId],
  );
  if (moments.length === 0) return null;
  const name = (id: PlayerId) => players.find((player) => player.id === id)?.name ?? common("deletedPlayer");

  return (
    // A quiet note, not a card: the bordered boxes stay for things you act on.
    <div className="space-y-2 rounded-2xl bg-muted px-4 py-3">
        {moments.map((moment) => (
          <p key={`${moment.playerId}-${moment.rivalId}`} className="flex gap-2 text-sm font-medium">
            <span aria-hidden="true">{RIVALRY_MOMENT_EMOJI[moment.code]}</span>
            <span>{m(rivalryLine(moment, viewerPlayerId, name))}</span>
          </p>
        ))}
    </div>
  );
}
