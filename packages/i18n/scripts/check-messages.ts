// Checks messages/*.json against the Spanish source. Runs in `pnpm lint`
// (and so in `pnpm check` and CI).
//
//   node packages/i18n/scripts/check-messages.ts [--require-complete] [messages dir]
//
// Fails when a catalog isn't valid JSON, a message doesn't parse as ICU
// MessageFormat, a translation has keys Spanish doesn't, or a translation uses
// different arguments or tags than the Spanish message. Missing translations
// are listed but only fail with --require-complete.

import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkCatalogs, type CatalogProblem } from "../src/catalog-check.ts";
import { defaultLocale, isLocale, locales } from "../src/locales.ts";

const args = process.argv.slice(2);
const requireComplete = args.includes("--require-complete");
const dir =
  args.find((arg) => !arg.startsWith("--")) ??
  fileURLToPath(new URL("../messages", import.meta.url));

const problems: CatalogProblem[] = [];
const catalogs: Record<string, unknown> = {};

for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
  const locale = basename(file, ".json");
  if (!isLocale(locale)) {
    problems.push({ locale, key: "", problem: `not a supported locale (${locales.join(", ")})` });
    continue;
  }
  try {
    catalogs[locale] = JSON.parse(readFileSync(join(dir, file), "utf8"));
  } catch (error) {
    problems.push({ locale, key: "", problem: `invalid JSON: ${(error as Error).message}` });
  }
}
for (const locale of locales) {
  if (!(locale in catalogs) && !problems.some((p) => p.locale === locale)) {
    problems.push({ locale, key: "", problem: `${locale}.json is missing` });
  }
}

const result = checkCatalogs(catalogs, { sourceLocale: defaultLocale, requireComplete });
problems.push(...result.problems);

for (const [locale, keys] of Object.entries(result.missing)) {
  if (keys.length && !requireComplete) {
    console.log(`${locale}.json: ${keys.length} message(s) not translated yet`);
  }
}

if (problems.length) {
  for (const { locale, key, problem } of problems) {
    console.error(`${locale}.json${key ? ` ${key}` : ""}: ${problem}`);
  }
  console.error(`\n${problems.length} problem(s) in the message catalogs.`);
  process.exit(1);
}

console.log(`Message catalogs OK (${Object.keys(catalogs).join(", ")}).`);
