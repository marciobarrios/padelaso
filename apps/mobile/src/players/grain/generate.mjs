// Draws the player card's grain: the web card's dither (Paper's Dithering
// shader, «warp» with a 4×4 Bayer matrix), which needs WebGL, as still frames
// the phone fades between. One turn of the wave is one loop. Run it again after
// changing a value here: node apps/mobile/src/players/grain/generate.mjs
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const FRAMES = 24;
const BACK = "#2f57f5";
const FRONT = "#5278ff";
// In points: wider and taller than the card's court, in dots of 2.
const WIDTH = 450;
const HEIGHT = 166;
const DOT = 2;
/** Pixels per dot: the dots stay sharp enough on a 3× screen for half the memory. */
const SCALE = 2;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const smoothstep = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function lit(column, row, time) {
  let x = ((column + 0.5) * DOT - WIDTH / 2) * 0.003;
  let y = (HEIGHT / 2 - (row + 0.5) * DOT) * 0.003;
  for (let i = 1; i < 6; i++) {
    x += (0.6 / i) * Math.cos(i * 2.5 * y + time);
    y += (0.6 / i) * Math.cos(i * 1.5 * x + time);
  }
  const shape = smoothstep(0.02, 1, 0.15 / Math.max(0.001, Math.abs(Math.sin(time - y - x))));
  return shape + BAYER[(row % 4) * 4 + (column % 4)] / 16 >= 1;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const columns = WIDTH / DOT;
const rows = HEIGHT / DOT;
const header = Buffer.alloc(13);
header.writeUInt32BE(columns * SCALE, 0);
header.writeUInt32BE(rows * SCALE, 4);
header.set([1, 3, 0, 0, 0], 8); // 1 bit per pixel, with a palette
const palette = Buffer.from(BACK.slice(1) + FRONT.slice(1), "hex");

for (let frame = 0; frame < FRAMES; frame++) {
  const stride = Math.ceil((columns * SCALE) / 8) + 1;
  const raw = Buffer.alloc(stride * rows * SCALE);
  for (let y = 0; y < rows * SCALE; y++) {
    for (let x = 0; x < columns * SCALE; x++) {
      if (lit(Math.floor(x / SCALE), Math.floor(y / SCALE), (frame / FRAMES) * 2 * Math.PI)) raw[y * stride + 1 + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", palette),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  writeFileSync(new URL(`court-${String(frame).padStart(2, "0")}.png`, import.meta.url), png);
}
