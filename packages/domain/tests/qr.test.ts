import { describe, expect, it } from "vitest";
import jsQR from "jsqr";

import { invitePath } from "../src/invites";
import { qrCode } from "../src/qr";

/** Paints the SVG path as a scanner would see it, `scale` pixels per square. */
function scan({ size, path }: { size: number; path: string }, scale = 4) {
  const width = size * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g))
    for (let dy = 0; dy < scale; dy++)
      for (let dx = 0; dx < scale; dx++) {
        const at = ((Number(y) * scale + dy) * width + Number(x) * scale + dx) * 4;
        pixels.fill(0, at, at + 3);
      }
  return jsQR(pixels, width, width)?.data;
}

describe("qrCode", () => {
  it.each([
    ["a group's link", `https://app.padelaso.com${invitePath("ABC123")}`],
    ["a personal link", `https://app.padelaso.com${invitePath("ABC123", "0123456789abcdef0123456789abcdef")}`],
  ])("scans back as %s", (_, url) => {
    expect(scan(qrCode(url))).toBe(url);
  });
});
