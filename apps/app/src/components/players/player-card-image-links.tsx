"use client";

import type { TimeRange } from "@padelaso/domain/stats";
import { ShareCardButton } from "@/components/cards/share-card";
import { useGroup } from "@/components/group/group-provider";

/**
 * Shares the player's cromo as an image (MAR-478, MAR-481): the share sheet
 * offers 9:16 for stories and 1:1 for the chat, for the same period as the
 * cromo on screen, with a link back to the player. Only the group's members
 * get the image.
 */
export function PlayerCardImageLinks({ playerId, range = "all", since = null }: {
  playerId: string;
  range?: TimeRange;
  /** When `range` began on screen (ms), so the image counts the same matches. */
  since?: number | null;
}) {
  const { activeGroup } = useGroup();
  if (!activeGroup) return null;
  const params = { player: playerId, range, ...(range !== "all" && since !== null ? { since: String(since) } : {}) };

  return (
    <div className="mx-auto w-full max-w-sm">
      <ShareCardButton
        card="player"
        groupId={activeGroup.id}
        params={params}
        link={{ kind: "player", groupId: activeGroup.id, playerId }}
      />
    </div>
  );
}
