// For a character no font has, `next/og` downloads a fallback from Google
// Fonts and sends the missing characters in the URL (`?text=…`), so part of a
// private group or player name would leave Padelaso. `keepTextCovered` replaces
// those characters before rendering. Geist covers Latin and Cyrillic; Greek,
// CJK, Hebrew, Arabic, Thai… come out as «?». Emojis stay: Satori draws them
// from Twemoji, by code point only.

import { Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

/** The code points a TrueType font maps (its `cmap`, formats 4 and 12). */
export function fontCodePoints(font: ArrayBufferLike): Set<number> {
  const view = new DataView(font);
  const tables = view.getUint16(4);
  let cmap = 0;
  for (let i = 0; i < tables; i++) {
    const record = 12 + i * 16;
    if (view.getUint32(record) === 0x636d6170 /* cmap */) cmap = view.getUint32(record + 8);
  }
  const points = new Set<number>();
  if (!cmap) return points;
  const subtables = view.getUint16(cmap + 2);
  for (let i = 0; i < subtables; i++) {
    const offset = cmap + view.getUint32(cmap + 4 + i * 8 + 4);
    const format = view.getUint16(offset);
    if (format === 4) {
      const segments = view.getUint16(offset + 6) / 2;
      const ends = offset + 14;
      const starts = ends + segments * 2 + 2;
      for (let s = 0; s < segments; s++) {
        const end = view.getUint16(ends + s * 2);
        for (let c = view.getUint16(starts + s * 2); c <= end && c !== 0xffff; c++) points.add(c);
      }
    } else if (format === 12) {
      const groups = view.getUint32(offset + 12);
      for (let g = 0; g < groups; g++) {
        const group = offset + 16 + g * 12;
        const end = view.getUint32(group + 4);
        for (let c = view.getUint32(group); c <= end; c++) points.add(c);
      }
    }
  }
  return points;
}

// Emojis Satori draws from Twemoji: full sequences, and pictographs written
// without the emoji selector (♥). Built from a string: the `v` flag needs
// ES2024, above the project's target.
// Only assigned emoji pictographs: Extended_Pictographic also reserves unassigned
// code points, which Satori treats as text.
const EMOJI = new RegExp("\\p{RGI_Emoji}|[\\p{Extended_Pictographic}&&\\p{Emoji}]\\uFE0F?", "gv");

/**
 * `text` with every character outside `covered` replaced: whitespace by a
 * plain space, anything else but emojis by «?».
 */
export function keepCovered(text: string, covered: ReadonlySet<number>): string {
  let result = "";
  let last = 0;
  for (const match of text.matchAll(EMOJI)) {
    result += replaceUncovered(text.slice(last, match.index), covered) + match[0];
    last = match.index + match[0].length;
  }
  return result + replaceUncovered(text.slice(last), covered);
}

function replaceUncovered(text: string, covered: ReadonlySet<number>): string {
  let result = "";
  for (const char of text) result += covered.has(char.codePointAt(0)!) ? char : /\s/.test(char) ? " " : "?";
  return result;
}

/**
 * The card's element tree with its components expanded (card components are
 * plain functions, without hooks) and every text passed through `keepCovered`.
 */
export function keepTextCovered(node: ReactNode, covered: ReadonlySet<number>): ReactNode {
  if (typeof node === "string") return keepCovered(node, covered);
  if (Array.isArray(node)) return node.map((child) => keepTextCovered(child, covered));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (typeof element.type === "function") {
    const render = element.type as (props: object) => ReactNode;
    const rendered = keepTextCovered(render(element.props), covered);
    // Keep the list key the component had.
    return isValidElement(rendered) && element.key !== null ? cloneElement(rendered, { key: element.key }) : rendered;
  }
  const children = element.props.children;
  if (children === undefined) return element;
  // Same shape as before (a single child stays single): Satori counts children.
  const kept = keepTextCovered(children, covered);
  return (element.type as unknown) === Fragment
    ? cloneElement(element, {}, kept)
    : cloneElement(element, { children: kept });
}
