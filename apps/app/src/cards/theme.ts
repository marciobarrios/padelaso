import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CARD_FORMATS, type CardFormat } from "@padelaso/data/cards";
import { fontCodePoints } from "./glyphs";

/** The app's dark theme, as in the invite preview (`join/[code]/opengraph-image.tsx`). */
export const CARD_COLORS = {
  background: "#11120e",
  surface: "#1c1e17",
  border: "#2e3127",
  primary: "#7ccf00",
  text: "#f5f5f0",
  muted: "#a1a39a",
  /** A rating that went down. */
  down: "#ff6467",
  gold: "#f5c542",
} as const;

/** The colours `CardFrame` draws with: the dark theme, or a Wrapped slide's. */
export type CardColors = Record<"background" | "surface" | "primary" | "text" | "muted", string>;

/**
 * Sizes for one format. Cards build one design and take every size and
 * spacing from here, so 9:16, 1:1 and 1.91:1 differ only in layout.
 */
export interface CardLayout {
  format: CardFormat;
  width: number;
  height: number;
  /** Space around the card and between its blocks. */
  padding: number;
  gap: number;
  /** `row` when blocks go side by side (the wide link preview), `column` otherwise. */
  direction: "row" | "column";
  /** Font sizes, from the card's headline down to footnotes. */
  text: { hero: number; title: number; body: number; small: number };
  /** Emoji and medal size in lists. */
  icon: number;
}

const LAYOUTS: Record<CardFormat, Omit<CardLayout, "format" | "width" | "height">> = {
  story: { padding: 88, gap: 40, direction: "column", text: { hero: 120, title: 64, body: 48, small: 36 }, icon: 72 },
  square: { padding: 56, gap: 20, direction: "column", text: { hero: 80, title: 48, body: 34, small: 26 }, icon: 48 },
  og: { padding: 48, gap: 20, direction: "row", text: { hero: 72, title: 40, body: 32, small: 24 }, icon: 40 },
};

export function cardLayout(format: CardFormat): CardLayout {
  return { format, ...CARD_FORMATS[format], ...LAYOUTS[format] };
}

/** Geist, as in the app. */
export const CARD_FONT = "Geist";

/**
 * Geist's TTFs, copied from the `geist` package into the app. Read from the
 * app's own folder: Vercel's function bundle has the package's files but not
 * pnpm's `node_modules/geist` link, so a path through it fails there (MAR-492).
 */
export const readCardFont = (file: "Geist-Regular.ttf" | "Geist-Bold.ttf") =>
  readFile(join(process.cwd(), "src/cards/fonts", file));

async function loadFonts() {
  // No fallback: next/og's own font draws only ASCII, so the cards would show «a?n».
  const [regular, bold] = await Promise.all([
    readCardFont("Geist-Regular.ttf"),
    readCardFont("Geist-Bold.ttf"),
  ]);
  const fonts = [
    { name: CARD_FONT, data: regular, weight: 400 as const, style: "normal" as const },
    { name: CARD_FONT, data: bold, weight: 700 as const, style: "normal" as const },
  ];
  const covered = new Set<number>();
  for (const font of fonts) {
    for (const point of fontCodePoints(font.data.buffer.slice(font.data.byteOffset, font.data.byteOffset + font.data.byteLength))) {
      covered.add(point);
    }
  }
  return { fonts, covered };
}

let fonts: ReturnType<typeof loadFonts> | undefined;

/**
 * The fonts for `ImageResponse`, read once per server, and the characters they
 * draw. Rejects when a file can't be read: the route reports it to Sentry and
 * answers 500, and the next card tries again.
 */
export function cardFonts() {
  fonts ??= loadFonts().catch((error: unknown) => {
    fonts = undefined;
    throw error;
  });
  return fonts;
}
