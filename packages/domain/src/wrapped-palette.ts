// The Wrapped's colours (MAR-497, MAR-496): each slide has its own bright
// background, the same in the web story and in its share image, so a slide
// and its picture match. Eight colours, assigned per slide (never at random),
// each with the text colour that passes WCAG AA on it (tested).

import type { GroupWrappedData, PlayerWrappedData } from "./wrapped";

export const WRAPPED_PALETTE = {
  lime: { background: "#C6F432", text: "#111111" },
  pink: { background: "#FF4F9A", text: "#111111" },
  blue: { background: "#2F5BFF", text: "#FFFFFF" },
  orange: { background: "#FF7A1A", text: "#111111" },
  violet: { background: "#7B2FF7", text: "#FFFFFF" },
  yellow: { background: "#FFD60A", text: "#111111" },
  mint: { background: "#1FE0B4", text: "#111111" },
  red: { background: "#D4202B", text: "#FFFFFF" },
} as const;

export type WrappedColorName = keyof typeof WRAPPED_PALETTE;
export type WrappedColor = (typeof WRAPPED_PALETTE)[WrappedColorName];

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

/** WCAG 2 contrast ratio between two `#RRGGBB` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
