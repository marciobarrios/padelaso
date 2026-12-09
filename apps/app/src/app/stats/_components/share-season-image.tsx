"use client";

import { ShareCardButton } from "@/components/cards/share-card";

/**
 * «Compartir imagen» (MAR-480): the closed season's recap card, shared through
 * the share sheet (MAR-481) in 9:16 or 1:1, with a link back to the season.
 */
export function ShareSeasonImageButton({ groupId, season }: { groupId: string; season: string }) {
  return (
    <ShareCardButton
      card="season-recap"
      groupId={groupId}
      params={{ season }}
      link={{ kind: "season", groupId, season }}
    />
  );
}
