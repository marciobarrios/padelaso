"use client";

import Link from "next/link";
import { UserCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Player } from "@padelaso/domain/types";
import { useAuth } from "@/components/auth/auth-provider";
import { PlayerAvatar } from "./player-avatar";
import { PlayerInviteButton } from "./player-invite-button";

interface PlayerListProps {
  players: Player[];
}

export function PlayerList({ players }: PlayerListProps) {
  const { user } = useAuth();
  const t = useTranslations("players");

  if (players.length === 0) {
    return (
      <p className="text-center text-muted-foreground py-12">
        {t("empty")}
      </p>
    );
  }

  return (
    <div className="divide-y divide-border">
      {players.map((player) => (
        <div key={player.id} className="flex items-center hover:bg-muted/50 transition-colors">
          <Link
            href={`/players/${player.id}`}
            className="flex items-center gap-3 px-4 py-3 flex-1 min-w-0"
          >
            <PlayerAvatar emoji={player.emoji} avatarSeed={player.avatarSeed} name={player.name} />
            <span className="font-medium flex-1">{player.name}</span>
            {player.userId === user?.id && (
              <UserCheck className="size-4 text-primary shrink-0" />
            )}
          </Link>
          {/* Players nobody has linked yet: send their owner a personal invite. */}
          {user && !player.userId && (
            <div className="pr-2 shrink-0">
              <PlayerInviteButton player={player} icon />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
