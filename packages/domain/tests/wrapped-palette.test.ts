import { describe, expect, it } from "vitest";
import { GROUP_SLIDE_COLORS, PLAYER_SLIDE_COLORS, WRAPPED_PALETTE } from "../src/wrapped-palette";

// The issue's acceptance criterion: every palette colour passes WCAG AA
// (4.5:1, normal-size text) with its text colour, so even the small footer reads.
describe("wrapped palette", () => {
  it.each(Object.entries(WRAPPED_PALETTE))("%s passes WCAG AA with its text colour on both ends of its gradient", (_, { background, front, text }) => {
    expect(contrastRatio(background, text)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(front, text)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["player", PLAYER_SLIDE_COLORS],
    ["group", GROUP_SLIDE_COLORS],
  ] as const)("never repeats a colour on neighbouring %s slides", (_, colors) => {
    const order = Object.values(colors);
    for (let i = 1; i < order.length; i++) expect(order[i]).not.toBe(order[i - 1]);
  });
});

/** WCAG 2 contrast ratio between two `#RRGGBB` colours, from 1 to 21. */
function contrastRatio(a: string, b: string): number {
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
