"use client";

import { Users, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from "@/components/ui/drawer";
import { PlayerAvatar } from "@/components/players/player-avatar";
import type { Player, PlayerId } from "@padelaso/domain/types";
import type { ReactNode } from "react";
import { sentenceToken } from "./season-selector";

interface PlayerFilterProps {
  players: Player[];
  selectedPlayer: PlayerId | null;
  onSelect: (playerId: PlayerId | null) => void;
  /** The words of the sentence it stands for; otherwise the pill. */
  children?: ReactNode;
}

export function PlayerFilter({
  players,
  selectedPlayer,
  onSelect,
  children,
}: PlayerFilterProps) {
  const t = useTranslations("stats.playerFilter");
  const selectedPlayerObj = selectedPlayer
    ? players.find((p) => p.id === selectedPlayer)
    : null;

  return (
    <Drawer>
      <DrawerTrigger asChild>
        {children ? (
          <button type="button" className={sentenceToken}>
            {children}
            <ChevronDown className="size-[0.45em] shrink-0" strokeWidth={3.2} aria-hidden="true" />
          </button>
        ) : (
        <button className="flex min-h-11 flex-auto items-center justify-center gap-2 rounded-full border-[3px] border-line bg-card px-3 text-sm font-extrabold text-foreground shadow-print hover:bg-muted">
          {selectedPlayerObj ? (
            <>
              <PlayerAvatar
                emoji={selectedPlayerObj.emoji}
                size="sm"
                className="size-5 text-xs"
              />
              <span className="max-w-[80px] truncate">
                {selectedPlayerObj.name}
              </span>
            </>
          ) : (
            <>
              <Users className="size-3.5" />
              <span>{t("all")}</span>
            </>
          )}
          <ChevronDown className="size-4" />
        </button>
        )}
      </DrawerTrigger>
      <DrawerContent aria-describedby={undefined}>
        <DrawerHeader>
          <DrawerTitle>{t("title")}</DrawerTitle>
        </DrawerHeader>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-4">
          <DrawerClose asChild>
            <button
              className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                !selectedPlayer
                  ? "bg-primary/10 text-primary"
                  : "hover:bg-muted"
              }`}
              onClick={() => onSelect(null)}
            >
              <div className="size-8 flex items-center justify-center rounded-full bg-muted shrink-0">
                <Users className="size-4" />
              </div>
              {t("all")}
            </button>
          </DrawerClose>
          {players.map((p) => (
            <DrawerClose key={p.id} asChild>
              <button
                className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  selectedPlayer === p.id
                    ? "bg-primary/10 text-primary"
                    : "hover:bg-muted"
                }`}
                onClick={() => onSelect(p.id)}
              >
                <PlayerAvatar emoji={p.emoji} size="sm" />
                {p.name}
              </button>
            </DrawerClose>
          ))}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
