import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import { seasonKeyOf } from "@padelaso/domain/seasons";
import { ShareCardButton } from "../cards/share-card";

/**
 * «Compartir imagen» beside «Compartir resumen» (MAR-480): the closed season's
 * recap card, sent through the share sheet (MAR-481) with a link back to the season.
 */
export function ShareSeasonImageButton({ groupId, season }: { groupId: string; season: GroupSeason }) {
  const key = seasonKeyOf(season);
  return (
    <ShareCardButton
      card="season-recap"
      groupId={groupId}
      params={{ season: key }}
      link={{ kind: "season", groupId, season: key }}
    />
  );
}
