// The Wrapped's colours (MAR-497, MAR-496): each slide has its own bright
// background, the same in the web story and in its share image, so a slide
// and its picture match. Eight colours, assigned per slide (never at random).
// Each fades into a second colour, `front`, through a dithered gradient (the
// retro grain); the text colour passes WCAG AA on both (tested).

import type { GroupWrappedData, PlayerWrappedData } from "./wrapped";

export const WRAPPED_PALETTE = {
  lime: { background: "#C6F432", front: "#1FE0B4", text: "#111111" },
  pink: { background: "#FF4F9A", front: "#FF9E2C", text: "#111111" },
  blue: { background: "#2F5BFF", front: "#8A1FE0", text: "#FFFFFF" },
  orange: { background: "#FF7A1A", front: "#FF3D7F", text: "#111111" },
  violet: { background: "#7B2FF7", front: "#C8146E", text: "#FFFFFF" },
  yellow: { background: "#FFD60A", front: "#FF8A1F", text: "#111111" },
  mint: { background: "#1FE0B4", front: "#C6F432", text: "#111111" },
  red: { background: "#D4202B", front: "#7A1FA8", text: "#FFFFFF" },
} as const;

export type WrappedColorName = keyof typeof WRAPPED_PALETTE;
export type WrappedColor = (typeof WRAPPED_PALETTE)[WrappedColorName];

/**
 * The story's animated background (MAR-496): Paper's `Dithering` shader with
 * `colorBack` = `background` and `colorFront` = `front`. The share images are
 * a still of it, so they stay PNGs.
 */
export const WRAPPED_DITHER = { shape: "warp", type: "4x4", size: 2, speed: 0.6 } as const;

/** A player slide, or the final summary card. */
export type PlayerWrappedSlideId = keyof PlayerWrappedData | "summary";
/** A group slide, or the final summary card. */
export type GroupWrappedSlideId = keyof GroupWrappedData | "summary";

/** Neighbouring slides never share a colour. */
export const PLAYER_SLIDE_COLORS: Record<PlayerWrappedSlideId, WrappedColorName> = {
  cover: "lime",
  sets: "pink",
  calendar: "blue",
  elo: "orange",
  partner: "violet",
  rivals: "red",
  signature: "yellow",
  archetype: "mint",
  hours: "blue",
  moments: "pink",
  summary: "lime",
};

export const GROUP_SLIDE_COLORS: Record<GroupWrappedSlideId, WrappedColorName> = {
  totals: "violet",
  calendar: "yellow",
  epicSet: "orange",
  awards: "mint",
  champions: "yellow",
  hours: "blue",
  moments: "pink",
  rivalries: "red",
  topPairs: "lime",
  horrorPairs: "violet",
  summary: "orange",
};

export function playerSlideColor(slide: PlayerWrappedSlideId): WrappedColor {
  return WRAPPED_PALETTE[PLAYER_SLIDE_COLORS[slide]];
}

export function groupSlideColor(slide: GroupWrappedSlideId): WrappedColor {
  return WRAPPED_PALETTE[GROUP_SLIDE_COLORS[slide]];
}
