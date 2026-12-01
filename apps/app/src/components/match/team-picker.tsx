"use client";

import { Player, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { cn } from "@/lib/utils";
import type { PairingPlayer } from "@padelaso/domain/pairings";
import { eloLabel } from "./pairing-suggestion";

interface TeamPickerProps {
  players: Player[];
  team1: PlayerId[];
  team2: PlayerId[];
  onToggle: (playerId: PlayerId) => void;
  /** Each player's Elo, when the group's ratings have loaded. */
  ratings?: Map<PlayerId, PairingPlayer>;
  /** Team 1's chance to win with these pairs, in percent. */
  team1Percent?: number;
}

export function TeamPicker({ players, team1, team2, onToggle, ratings, team1Percent }: TeamPickerProps) {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const name = (p: Player) => {
    const rating = ratings?.get(p.id);
    return (
      <span className="min-w-0 text-left">
        <span className="block font-medium text-sm truncate">{p.name}</span>
        {rating && (
          <span className="block text-xs leading-tight text-muted-foreground">{eloLabel(rating)}</span>
        )}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground text-center">
        Toca un jugador para cambiar de equipo
      </p>

      <div className="grid grid-cols-2 gap-4">
        {/* Team 1 */}
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-center text-blue-500">
            Equipo 1
          </h3>
          <div className="space-y-2">
            {team1.map((id) => {
              const p = playerMap.get(id);
              if (!p) return null;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onToggle(id)}
                  className={cn(
                    "w-full flex items-center gap-2 p-3 rounded-lg border-2 border-blue-500/30 bg-blue-500/10 transition-colors hover:bg-blue-500/20"
                  )}
                >
                  <PlayerAvatar emoji={p.emoji} size="md" />
                  {name(p)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Team 2 */}
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-center text-orange-500">
            Equipo 2
          </h3>
          <div className="space-y-2">
            {team2.map((id) => {
              const p = playerMap.get(id);
              if (!p) return null;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onToggle(id)}
                  className={cn(
                    "w-full flex items-center gap-2 p-3 rounded-lg border-2 border-orange-500/30 bg-orange-500/10 transition-colors hover:bg-orange-500/20"
                  )}
                >
                  <PlayerAvatar emoji={p.emoji} size="md" />
                  {name(p)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {team1Percent !== undefined && (
        <p className="text-sm text-center tabular-nums">
          <span className="text-muted-foreground">Con estas parejas: </span>
          <span className="font-medium text-blue-500">Equipo 1 {team1Percent}%</span>
          <span className="text-muted-foreground"> · </span>
          <span className="font-medium text-orange-500">Equipo 2 {100 - team1Percent}%</span>
        </p>
      )}
    </div>
  );
}
