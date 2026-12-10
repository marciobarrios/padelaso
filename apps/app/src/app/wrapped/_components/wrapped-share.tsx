"use client";

import type { GroupWrappedSlideId, PlayerWrappedSlideId } from "@padelaso/domain/wrapped-palette";

/** The slide on screen, as the share images (MAR-497) need it. */
export type WrappedShareSlide =
  | { scope: "player"; slide: PlayerWrappedSlideId; playerId: string }
  | { scope: "group"; slide: GroupWrappedSlideId };

export interface WrappedShareProps {
  groupId: string;
  year: number;
  /** The slide on screen; the summary card is `slide: "summary"`. */
  current: WrappedShareSlide;
  /** The story pauses while the share sheet is open. */
  onOpenChange: (open: boolean) => void;
}

/**
 * «Compartir» on each slide of the Wrapped story (MAR-496). The images and
 * their route come with MAR-497, which fills this in with the shared
 * `ShareCardButton` (components/cards/share-card.tsx), as the post-match cards
 * do: same sheet, 9:16 or 1:1, system share and `card_shares`. The slide's
 * color is `playerSlideColor` / `groupSlideColor` from
 * `@padelaso/domain/wrapped-palette`, so the image matches the story.
 *
 * Until then it renders nothing, so no slide offers an image that can't load.
 */
export function WrappedShare(props: WrappedShareProps) {
  void props;
  return null;
}
