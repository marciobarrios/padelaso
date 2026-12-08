// Checks messages/*.json against the Spanish source. Runs in `pnpm lint`
// (and so in `pnpm check` and CI).
//
//   node packages/i18n/scripts/check-messages.ts [--require-complete[=en,ca]] [messages dir]
//
// Fails when a catalog isn't valid JSON, a message doesn't parse as ICU
// MessageFormat, a translation has keys Spanish doesn't, or a translation uses
// different arguments or tags than the Spanish message. Missing translations
// are listed but only fail with --require-complete (every translation) or
// --require-complete=en,ca (only those locales).

import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkCatalogs, type CatalogProblem } from "../src/catalog-check.ts";
import { defaultLocale, draftLocales, isCatalogLocale, locales } from "../src/locales.ts";

const args = process.argv.slice(2);
const completeFlag = args.find(
  (arg) => arg === "--require-complete" || arg.startsWith("--require-complete="),
);
const requireComplete: boolean | string[] =
  completeFlag === undefined
    ? false
    : completeFlag.includes("=")
      ? completeFlag.slice(completeFlag.indexOf("=") + 1).split(",").filter(Boolean)
      : true;
const dir =
  args.find((arg) => !arg.startsWith("--")) ??
  fileURLToPath(new URL("../messages", import.meta.url));

const problems: CatalogProblem[] = [];
if (Array.isArray(requireComplete)) {
  for (const locale of requireComplete.filter((tag) => !isCatalogLocale(tag))) {
    problems.push({ locale, key: "", problem: "--require-complete names an unsupported locale" });
  }
}
const catalogs: Record<string, unknown> = {};

for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
  const locale = basename(file, ".json");
  if (!isCatalogLocale(locale)) {
    problems.push({
      locale,
      key: "",
      problem: `not a supported locale (${[...locales, ...draftLocales].join(", ")})`,
    });
    continue;
  }
  try {
    catalogs[locale] = JSON.parse(readFileSync(join(dir, file), "utf8"));
  } catch (error) {
    problems.push({ locale, key: "", problem: `invalid JSON: ${(error as Error).message}` });
  }
}
// Draft languages are optional unless --require-complete names them: a messages
// dir only needs the languages the apps show and the ones it must have complete.
const requiredCatalogs = new Set<string>([...locales, ...(Array.isArray(requireComplete) ? requireComplete : [])]);
for (const locale of requiredCatalogs) {
  if (!(locale in catalogs) && !problems.some((p) => p.locale === locale)) {
    problems.push({ locale, key: "", problem: `${locale}.json is missing` });
  }
}

const result = checkCatalogs(catalogs, { sourceLocale: defaultLocale, requireComplete });
problems.push(...result.problems);

for (const [locale, keys] of Object.entries(result.missing)) {
  const required = requireComplete === true || (requireComplete && requireComplete.includes(locale));
  if (keys.length && !required) {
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
