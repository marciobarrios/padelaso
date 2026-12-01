"use client";

import type { Player, PlayerId } from "@padelaso/domain/types";
import { ELO_CALIBRATION_MATCHES, expectedScore } from "@padelaso/domain/elo";
import type { PairingPlayer, PairingSuggestion } from "@padelaso/domain/pairings";
import { Button } from "@/components/ui/button";
import { Check, Scale } from "lucide-react";

/** Short Elo label for a player in the team picker. */
export function eloLabel(player: PairingPlayer): string {
  if (player.unrated) return "Nuevo · sin partidos";
  const rating = `Elo ${Math.round(player.rating)}`;
  return player.provisional ? `${rating} · en calibración ${player.matches}/${ELO_CALIBRATION_MATCHES}` : rating;
}

/** Team 1's percentage; team 2 gets the rest, so the pair always adds up to 100. */
export function team1Percent(team1: PlayerId[], team2: PlayerId[], players: PairingPlayer[]): number {
  const rating = new Map(players.map((player) => [player.playerId, player.rating]));
  const mean = (team: PlayerId[]) => team.reduce((sum, id) => sum + (rating.get(id) ?? 0), 0) / team.length;
  return Math.round(expectedScore(mean(team1), mean(team2)) * 100);
}

const sameTeam = (a: PlayerId[], b: PlayerId[]) => a.length === b.length && a.every((id) => b.includes(id));

const names = (ids: PlayerId[], playerMap: Map<PlayerId, Player>) =>
  ids.map((id) => playerMap.get(id)?.name ?? "?").join(" y ");

const list = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`;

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
  const playerMap = new Map(players.map((player) => [player.id, player]));
  const { suggested } = suggestion;
  const inUse =
    (sameTeam(team1, suggested.team1) && sameTeam(team2, suggested.team2)) ||
    (sameTeam(team1, suggested.team2) && sameTeam(team2, suggested.team1));
  const suggestedPercent = Math.round(suggested.team1WinProbability * 100);

  const newcomers = suggestion.players.filter((player) => player.unrated).map((player) => playerMap.get(player.playerId)?.name ?? "?");
  const calibrating = suggestion.players
    .filter((player) => player.provisional && !player.unrated)
    .map((player) => playerMap.get(player.playerId)?.name ?? "?");
  const caveats = [
    calibrating.length > 0 && `${list(calibrating)} ${calibrating.length === 1 ? "está" : "están"} en calibración`,
    newcomers.length > 0 && `${list(newcomers)} aún no ${newcomers.length === 1 ? "tiene" : "tienen"} partidos`,
  ].filter(Boolean);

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
          <span className="font-medium text-blue-500">{names(suggested.team1, playerMap)}</span>{" "}
          <span className="font-medium">{suggestedPercent}%</span>
          <span className="text-muted-foreground"> contra </span>
          <span className="font-medium text-orange-500">{names(suggested.team2, playerMap)}</span>{" "}
          <span className="font-medium">{100 - suggestedPercent}%</span>
        </p>
        <p className="text-xs text-muted-foreground">El porcentaje es la probabilidad de ganar de cada pareja.</p>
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
          Estimación aproximada: {caveats.join(" y ")}.
        </p>
      )}
    </section>
  );
}
