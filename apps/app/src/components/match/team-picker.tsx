"use client";

import { useTranslations } from "next-intl";
import { Player, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { cn } from "@/lib/utils";
import { teamTint } from "./team-colors";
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
        <div className="space-y-3">
          <h3 className={cn("rounded-full px-3 py-1 text-center text-base font-heading font-bold", teamTint[1])}>
            {t("team1")}
          </h3>
          <div className="space-y-3">
            {team1.map((id) => {
              const p = playerMap.get(id);
              if (!p) return null;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onToggle(id)}
                  className={cn(
                    "w-full flex items-center gap-2 p-3 rounded-[14px] border-2 border-line bg-card text-left shadow-print transition-colors hover:bg-muted active:translate-y-px active:shadow-none"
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
        <div className="space-y-3">
          <h3 className={cn("rounded-full px-3 py-1 text-center text-base font-heading font-bold", teamTint[2])}>
            {t("team2")}
          </h3>
          <div className="space-y-3">
            {team2.map((id) => {
              const p = playerMap.get(id);
              if (!p) return null;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onToggle(id)}
                  className={cn(
                    "w-full flex items-center gap-2 p-3 rounded-[14px] border-2 border-line bg-card text-left shadow-print transition-colors hover:bg-muted active:translate-y-px active:shadow-none"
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

      {footer}
    </div>
  );
}
