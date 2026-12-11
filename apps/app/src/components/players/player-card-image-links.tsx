"use client";

import { ShareCardButton } from "@/components/cards/share-card";
import { useGroup } from "@/components/group/group-provider";

/**
 * Shares the player's cromo as an image (MAR-478, MAR-481): the share sheet
 * offers 9:16 for stories and 1:1 for the chat, over all time like the cromo
 * on screen, with a link back to the player. Only the group's members
 * get the image.
 */
export function PlayerCardImageLinks({ playerId }: { playerId: string }) {
  const { activeGroup } = useGroup();
  if (!activeGroup) return null;

  return (
    <div className="mx-auto w-full max-w-sm">
      <ShareCardButton
        card="player"
        groupId={activeGroup.id}
        params={{ player: playerId }}
        link={{ kind: "player", groupId: activeGroup.id, playerId }}
      />
    </div>
  );
}
