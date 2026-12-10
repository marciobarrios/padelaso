import { deflateSync } from "node:zlib";

// A dithered two-colour gradient, as a PNG data URL for a card's background
// (MAR-497). Ordered dithering on an 8×8 Bayer matrix, like the web story's
// animated background (Paper's Dithering shader, MAR-496), frozen in one frame.

const BAYER_8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

/**
 * How much of the front colour a point shows, 0–1: little at the top, where
 * the header and the title sit, growing towards the bottom in a slow wave.
 */
function shape(u: number, v: number, seed: number): number {
  const wave = 0.12 * Math.sin((u * 1.6 + v * 0.9 + seed) * Math.PI);
  const glow = 0.35 * Math.exp(-((u - 0.85) ** 2 + (v - 0.95) ** 2) * 3);
  return Math.min(1, Math.max(0, v * 0.75 - 0.08 + wave + glow));
}

const cache = new Map<string, string>();

export function ditherBackground(options: {
  width: number;
  height: number;
  /** `#RRGGBB` */
  back: string;
  front: string;
  /** Pixels per dither dot: the retro grain. */
  cell: number;
  /** Shifts the wave so neighbouring slides don't look the same. */
  seed?: number;
}): string {
  // A handful of slides × formats × colours: draw each once per server.
  const key = JSON.stringify(options);
  let url = cache.get(key);
  if (!url) {
    url = draw(options);
    cache.set(key, url);
  }
  return url;
}

function draw({ width, height, back, front, cell, seed = 0 }: Parameters<typeof ditherBackground>[0]): string {
  const rowBytes = Math.ceil(width / 8);
  const stride = rowBytes + 1;
  const raw = Buffer.alloc(stride * height);
  const columns = Math.ceil(width / cell);
  const dots = new Uint8Array(columns);
  for (let y = 0; y < height; y++) {
    const offset = y * stride;
    // Every row of a dot is the same as its first: copy it.
    if (y % cell !== 0) {
      raw.copy(raw, offset, offset - stride, offset);
      continue;
    }
    // One shape value and one threshold per dot, then its pixels.
    const cy = y / cell;
    for (let cx = 0; cx < columns; cx++) {
      dots[cx] = shape((cx * cell) / width, y / height, seed) > (BAYER_8[cy % 8][cx % 8] + 0.5) / 64 ? 1 : 0;
    }
    for (let x = 0; x < width; x++) {
      if (dots[Math.floor(x / cell)]) raw[offset + 1 + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return `data:image/png;base64,${png(width, height, [back, front], raw).toString("base64")}`;
}

/** A 1-bit palette PNG: two colours, `raw` already filtered (filter 0 per row). */
function png(width: number, height: number, palette: string[], raw: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([1, 3, 0, 0, 0], 8); // bit depth 1, palette, deflate, filter 0, no interlace
  const colors = Buffer.from(palette.flatMap((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", colors),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
