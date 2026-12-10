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
    <ShareCardButton
      {...wrappedShareCard({ ...current, groupId, year })}
      onOpenChange={onOpenChange}
      // The outline button's hover turns the label into the app's foreground (white
      // on a dark theme). On a bright slide that colour stays the slide's own.
      className="rounded-full border-2 border-[var(--story-fg)] bg-[var(--story-bg)] font-bold text-[var(--story-fg)] hover:bg-[var(--story-bg)] hover:text-[var(--story-fg)] aria-expanded:bg-[var(--story-bg)] aria-expanded:text-[var(--story-fg)] dark:bg-[var(--story-bg)] dark:hover:bg-[var(--story-bg)] dark:hover:text-[var(--story-fg)] dark:aria-expanded:bg-[var(--story-bg)] dark:aria-expanded:text-[var(--story-fg)]"
    />
  );
}
