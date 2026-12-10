"use client";

import type { GroupWrappedSlideId, PlayerWrappedSlideId } from "@padelaso/domain/wrapped-palette";
import { ShareCardButton } from "@/components/cards/share-card";
import { wrappedShareCard } from "@/components/cards/share-wrapped";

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
 * «Compartir» on each slide of the Wrapped story (MAR-496): the shared
 * `ShareCardButton`, as the post-match cards use it (same sheet, 9:16 or 1:1,
 * system share and `card_shares`), with the slide's image from MAR-497.
 */
export function WrappedShare({ groupId, year, current, onOpenChange }: WrappedShareProps) {
  return (
    // In the slide's colours and solid, so it reads over the dithered grain.
    <div className="[&>button]:rounded-full [&>button]:border-2 [&>button]:border-[var(--story-fg)] [&>button]:bg-[var(--story-bg)] [&>button]:font-bold [&>button]:text-[var(--story-fg)]">
      <ShareCardButton {...wrappedShareCard({ ...current, groupId, year })} onOpenChange={onOpenChange} />
    </div>
  );
}
