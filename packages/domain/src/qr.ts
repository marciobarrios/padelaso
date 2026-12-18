import { encode } from "uqr";

/** A QR code as an SVG path of dark squares, one unit each, inside a `size` × `size` view box. */
export interface QrCode {
  size: number;
  path: string;
}

/**
 * Draws `text` as a QR code on the device, so an invite link never leaves it.
 * The box includes the four-square light margin scanners need around the code.
 * Nothing smudges a screen, so the lowest error correction: fewer, larger
 * squares read from further away.
 */
export function qrCode(text: string): QrCode {
  const { data, size } = encode(text, { ecc: "L", border: 4 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return { size, path };
}
