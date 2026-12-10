import { describe, expect, it } from "vitest";
import { contrastRatio, GROUP_SLIDE_COLORS, PLAYER_SLIDE_COLORS, WRAPPED_PALETTE } from "../src/wrapped-palette";

// The issue's acceptance criterion: every palette colour passes WCAG AA
// (4.5:1, normal-size text) with its text colour, so even the small footer reads.
describe("wrapped palette", () => {
  it.each(Object.entries(WRAPPED_PALETTE))("%s passes WCAG AA with its text colour", (_, { background, text }) => {
    expect(contrastRatio(background, text)).toBeGreaterThanOrEqual(4.5);
  });

  it("measures contrast as WCAG does", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });

  it.each([
    ["player", PLAYER_SLIDE_COLORS],
    ["group", GROUP_SLIDE_COLORS],
  ] as const)("never repeats a colour on neighbouring %s slides", (_, colors) => {
    const order = Object.values(colors);
    for (let i = 1; i < order.length; i++) expect(order[i]).not.toBe(order[i - 1]);
  });
});
