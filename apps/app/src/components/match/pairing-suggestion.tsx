"use client";

import { useFormatter } from "next-intl";
import type { Player, PlayerId } from "@padelaso/domain/types";
import { calibrationBadge, shownElo } from "@padelaso/domain/elo-display";
import { pairWinProbability, type PairingPlayer, type PairingSuggestion } from "@padelaso/domain/pairings";
import { Button } from "@/components/ui/button";
import { DELETED_PLAYER_LABEL } from "@/lib/match-team";
import { buildPlayerMap } from "@/lib/utils";
import { Check, Scale } from "lucide-react";

/** Short Elo label for a player in the team picker. */
export function eloLabel(player: PairingPlayer): string {
  if (player.unrated) return "Nuevo · sin partidos";
  const rating = `Elo ${shownElo(player.rating)}`;
  return player.provisional ? `${rating} · ${calibrationBadge(player.matches)}` : rating;
}

/** Team 1's chance to win, in percent; team 2 gets the rest, so they add up to 100. */
export function team1Percent(players: PairingPlayer[], team1: PlayerId[], team2: PlayerId[]): number {
  return Math.round(pairWinProbability(players, team1, team2) * 100);
}

const sameTeam = (a: PlayerId[], b: PlayerId[]) => a.length === b.length && a.every((id) => b.includes(id));

interface PairingSuggestionCardProps {
  suggestion: PairingSuggestion;
  players: Player[];
  team1: PlayerId[];
  team2: PlayerId[];
  onUse: (team1: PlayerId[], team2: PlayerId[]) => void;
}

/**
 * The most balanced pairing by group Elo, offered as a one-tap option (MAR-243).
 * It never changes the teams by itself.
 */
export function PairingSuggestionCard({ suggestion, players, team1, team2, onUse }: PairingSuggestionCardProps) {
  const format = useFormatter();
  const list = (items: string[]) => format.list(items, { type: "conjunction" });
  const playerMap = buildPlayerMap(players);
  const nameOf = (id: PlayerId) => playerMap.get(id)?.name ?? DELETED_PLAYER_LABEL;
  const names = (ids: PlayerId[]) => list(ids.map(nameOf));
  const { suggested } = suggestion;
  const inUse =
    (sameTeam(team1, suggested.team1) && sameTeam(team2, suggested.team2)) ||
    (sameTeam(team1, suggested.team2) && sameTeam(team2, suggested.team1));
  const suggestedPercent = team1Percent(suggestion.players, suggested.team1, suggested.team2);

  const namesWhere = (keep: (player: PairingPlayer) => boolean) =>
    suggestion.players.filter(keep).map((player) => nameOf(player.playerId));
  const newcomers = namesWhere((player) => player.unrated);
  const calibrating = namesWhere((player) => player.provisional && !player.unrated);
  const caveats = [
    calibrating.length > 0 && `${list(calibrating)} ${calibrating.length === 1 ? "está" : "están"} en calibración`,
    newcomers.length > 0 && `${list(newcomers)} aún no ${newcomers.length === 1 ? "tiene" : "tienen"} partidos`,
  ].filter((caveat): caveat is string => Boolean(caveat));

  return (
    <section aria-labelledby="pairing-suggestion-title" className="rounded-xl border-2 border-dashed border-border p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Scale className="size-4 text-primary shrink-0" aria-hidden />
        <h3 id="pairing-suggestion-title" className="text-sm font-medium">
          Sugerencia: parejas equilibradas
        </h3>
      </div>

      <div className="space-y-1">
        <p className="text-sm tabular-nums">
          <span className="font-medium text-blue-500">{names(suggested.team1)}</span>{" "}
          <span className="font-medium">{suggestedPercent}%</span>
          <span className="text-muted-foreground"> contra </span>
          <span className="font-medium text-orange-500">{names(suggested.team2)}</span>{" "}
          <span className="font-medium">{100 - suggestedPercent}%</span>
        </p>
        <p className="text-xs text-muted-foreground">Opciones de cada pareja según el nivel Elo (un empate cuenta como media victoria).</p>
      </div>

      {inUse ? (
        <p className="flex items-center gap-1 text-xs font-medium text-primary">
          <Check className="size-3.5" aria-hidden />
          Estáis usando la sugerencia
        </p>
      ) : (
        <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => onUse(suggested.team1, suggested.team2)}>
          Usar estas parejas
        </Button>
      )}

      <p className="text-xs text-muted-foreground">
        Según el nivel Elo del grupo, es el reparto más igualado. Es solo una idea: jugad con quien queráis. No cambia
        el nivel Elo ni da ventaja a nadie.
      </p>
      {caveats.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Estimación aproximada: {list(caveats)}.
        </p>
      )}
    </section>
  );
}
