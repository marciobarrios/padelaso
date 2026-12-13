"use client";

import { useTranslations } from "next-intl";
import { Player, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface TeamPickerProps {
  players: Player[];
  team1: PlayerId[];
  team2: PlayerId[];
  onToggle: (playerId: PlayerId) => void;
  /** A short line under each player's name. */
  subtitles?: Map<PlayerId, string>;
  /** Shown under the teams. */
  footer?: ReactNode;
}

export function TeamPicker({ players, team1, team2, onToggle, subtitles, footer }: TeamPickerProps) {
  const t = useTranslations("matches");
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const name = (p: Player) => {
    const subtitle = subtitles?.get(p.id);
    return (
      <span className="min-w-0 text-left">
        <span className="block font-medium text-sm truncate">{p.name}</span>
        {subtitle && (
          <span className="block text-xs leading-tight text-muted-foreground">{subtitle}</span>
        )}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground text-center">
        {t("teamPicker.hint")}
      </p>

      <div className="grid grid-cols-2 gap-4">
        {/* Team 1 */}
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-center text-blue-500">
            {t("team1")}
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
                  <PlayerAvatar emoji={p.emoji} avatarSeed={p.avatarSeed} size="md" />
                  {name(p)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Team 2 */}
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-center text-orange-500">
            {t("team2")}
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
                  <PlayerAvatar emoji={p.emoji} avatarSeed={p.avatarSeed} size="md" />
                  {name(p)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {footer}
    </div>
  );
}
