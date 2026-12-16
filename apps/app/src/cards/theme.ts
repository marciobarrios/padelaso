import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CARD_FORMATS, type CardFormat } from "@padelaso/data/cards";
import { fontCodePoints } from "./glyphs";

/** The app's Cape palette: paper, ink lines with hard shadows, the court's blue and the sun's yellow. */
export const CARD_COLORS = {
  background: "#fffdf7",
  surface: "#ffffff",
  /** Lines and the hard shadows under boxes. */
  border: "#14163a",
  /** Highlights on white: a won set's team, the MVP, a rating that went up. */
  primary: "#2f57f5",
  text: "#14163a",
  muted: "#4a4e78",
  /** A rating that went up or down. */
  up: "#0a7d4a",
  down: "#be174e",
  gold: "#ffe14d",
  /** Rules inside a box, between rows. */
  rule: "#d9dbec",
  /** A lost set's score. */
  lose: "#7d82a8",
  mint: "#c9f5e2",
  rose: "#ffd0e6",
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

/** Bricolage Grotesque, as in the app; Geist draws what Bricolage's subset lacks. */
export const CARD_FONT = "Bricolage";
/** The app's condensed display cut, for names, titles and scores. */
export const CARD_DISPLAY_FONT = "Bricolage Display";
/** JetBrains Mono, for the app's small uppercase labels. */
export const CARD_MONO_FONT = "JetBrains Mono";

type CardFontFile =
  | "Bricolage-Medium.ttf"
  | "Bricolage-ExtraBold.ttf"
  | "Bricolage-Display.ttf"
  | "JetBrainsMono-SemiBold.ttf"
  | "Geist-Regular.ttf"
  | "Geist-Bold.ttf";

/**
 * The fonts' TTFs, in the app's own folder: Satori reads TTF, not the app's
 * variable WOFF2, so the Bricolage and JetBrains Mono files are static cuts
 * of `src/fonts`. Vercel's function bundle has this folder but not pnpm's
 * `node_modules/geist` link, so a path through it fails there (MAR-492).
 */
export const readCardFont = (file: CardFontFile) => readFile(join(process.cwd(), "src/cards/fonts", file));

async function loadFonts() {
  // No fallback: next/og's own font draws only ASCII, so the cards would show «a?n».
  const files = [
    [CARD_FONT, "Bricolage-Medium.ttf", 500],
    [CARD_FONT, "Bricolage-ExtraBold.ttf", 800],
    [CARD_DISPLAY_FONT, "Bricolage-Display.ttf", 800],
    [CARD_MONO_FONT, "JetBrainsMono-SemiBold.ttf", 600],
    ["Geist", "Geist-Regular.ttf", 400],
    ["Geist", "Geist-Bold.ttf", 700],
  ] as const;
  const fonts = await Promise.all(
    files.map(async ([name, file, weight]) => ({ name, data: await readCardFont(file), weight, style: "normal" as const })),
  );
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
