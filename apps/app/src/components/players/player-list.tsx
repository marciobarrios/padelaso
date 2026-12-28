"use client";

import { DetailLink } from "@/components/layout/detail-link";
import { UserCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { isSampleGroup } from "@padelaso/domain/groups";
import { Player } from "@padelaso/domain/types";
import { useAuth } from "@/components/auth/auth-provider";
import { Ball } from "@/components/layout/ball";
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
        <Ball />
        {t("empty")}
      </p>
    );
  }

  return (
    <div className="space-y-3 p-4">
      {players.map((player) => (
        <div key={player.id} data-mine={!!user && player.userId === user.id}
          className="flex items-center rounded-[16px] border-2 border-line bg-card transition-colors hover:bg-muted data-[mine=true]:bg-sun data-[mine=true]:text-ink data-[mine=true]:shadow-print">
          <DetailLink
            href={`/players/${player.id}`}
            className="flex items-center gap-3 px-4 py-3 flex-1 min-w-0 rounded-[14px]"
          >
            <PlayerAvatar emoji={player.emoji} name={player.name} />
            <span className="font-bold flex-1 break-words">{player.name}</span>
            {user && player.userId === user.id && (
              <span className="inline-flex items-center gap-1 rounded-full border border-ink bg-white px-2 py-1 font-mono text-[11px]">
                <UserCheck className="size-4 shrink-0" />{t("profile.linked")}
              </span>
            )}
          </DetailLink>
          {/* Players nobody has linked yet: send their owner a personal invite. */}
          {user && !player.userId && !isSampleGroup(player.groupId) && (
            <div className="pr-2 shrink-0">
              <PlayerInviteButton player={player} compact />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
