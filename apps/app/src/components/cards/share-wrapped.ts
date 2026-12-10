import type { GroupWrappedSlideId, PlayerWrappedSlideId } from "@padelaso/domain/wrapped-palette";
import type { ShareCardProps } from "./share-card";

/**
 * What `ShareCardButton` needs to share one slide of the yearly Wrapped, or
 * its final summary card (`slide: "summary"`), as an image (MAR-497). The
 * story (MAR-496) puts `<ShareCardButton {...wrappedShareCard(…)} />` on each
 * slide: same sheet, sizes and `card_shares` count as the other cards. The
 * link back opens the Wrapped in that group.
 */
export function wrappedShareCard(
  target:
    | { scope: "player"; groupId: string; year: number; playerId: string; slide: PlayerWrappedSlideId }
    | { scope: "group"; groupId: string; year: number; slide: GroupWrappedSlideId },
): ShareCardProps {
  const { groupId, year, slide } = target;
  const link = { kind: "wrapped", groupId, year } as const;
  return target.scope === "player"
    ? { card: "wrapped-player", groupId, params: { player: target.playerId, year: String(year), slide }, link }
    : { card: "wrapped-group", groupId, params: { year: String(year), slide }, link };
}
