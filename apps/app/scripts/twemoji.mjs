// Writes src/cards/twemoji.json: the Twemoji drawing of every emoji Padelaso
// itself puts on an image, so drawing one doesn't need jsDelivr.
// Run `pnpm --filter @padelaso/app twemoji` after adding an emoji.

import { globSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(import.meta.dirname, "../../..");
const SOURCES = [
  "packages/domain/src/**/*.ts",
  "packages/i18n/messages/es.json",
  "apps/app/src/cards/*.{ts,tsx}",
  "apps/app/src/app/**/opengraph-image.tsx",
];
const EMOJI = /\p{RGI_Emoji}|[\p{Extended_Pictographic}&&\p{Emoji}]\uFE0F?/gv;

/** Every emoji written in the code and copy that image cards draw from. */
export function ownEmojis() {
  const files = globSync(SOURCES, { cwd: root }).filter((file) => !/\.test\.tsx?$/.test(file));
  return [...new Set(files.flatMap((file) => readFileSync(join(root, file), "utf8").match(EMOJI) ?? []))];
}

/** Twemoji's file name for an emoji, as `next/og` asks for it. */
export function twemojiCode(emoji) {
  const text = emoji.includes("\u200D") ? emoji : emoji.replaceAll("\uFE0F", "");
  return Array.from(text, (char) => char.codePointAt(0).toString(16)).join("-");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // The version next/og downloads, so both draw the same.
  const codes = ownEmojis().map(twemojiCode).sort();
  const drawings = await Promise.all(
    codes.map(async (code) => {
      const response = await fetch(`https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/${code}.svg`);
      if (!response.ok) throw new Error(`Twemoji has no ${code}: ${response.status}`);
      return [code, await response.text()];
    }),
  );
  writeFileSync(join(root, "apps/app/src/cards/twemoji.json"), `${JSON.stringify(Object.fromEntries(drawings), null, 2)}\n`);
  console.log(`${drawings.length} emojis`);
}
