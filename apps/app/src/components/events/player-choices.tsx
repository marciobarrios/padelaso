"use client";

import type { Player, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";

export interface PlayerGroup {
  /** «Ganan» / «Pierden» once the match has a winner; no caption otherwise. */
  label?: string;
  players: Player[];
}

/** Bordered player rows, grouped by team, for picking who an event is for. */
export function PlayerChoices({ groups, onSelect }: { groups: PlayerGroup[]; onSelect: (id: PlayerId) => void }) {
  return (
    <div className="space-y-3">
      {groups.map((group, index) => (
        <div key={group.label ?? index} role="group" aria-label={group.label} className="space-y-2">
          {group.label && (
            <p className="uppercase px-0.5 text-[10.5px] font-semibold tracking-[.08em] text-muted-foreground">{group.label}</p>
          )}
          {group.players.map((player) => (
            <button
              key={player.id}
              type="button"
              onClick={() => onSelect(player.id)}
              className="flex min-h-14 w-full items-center gap-3 rounded-[14px] border-[2.5px] border-line bg-card px-3 py-2 text-left text-[15px] font-bold shadow-[3px_3px_0_var(--line)] transition-transform active:translate-x-0.5 active:translate-y-0.5 active:shadow-none motion-reduce:transition-none dark:shadow-none"
            >
              <PlayerAvatar emoji={player.emoji} size="sm" />
              <span className="min-w-0 truncate">{player.name}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
