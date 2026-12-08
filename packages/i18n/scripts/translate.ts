// Drafts translations for new or changed Spanish messages with Claude.
//
//   pnpm --filter @padelaso/i18n translate [--check | --accept] [--locale en]
//
// For each translation (every locale but Spanish), it compares messages/es.json
// with messages/<locale>.json and translated-from/<locale>.json, the Spanish
// each translation was drafted from. It sends only new and changed messages,
// with GLOSSARY.md and the tone notes, checks each draft with the catalog check
// (valid ICU, same arguments and tags as the Spanish) and writes the ones that
// pass. Drafts still need a fluent reviewer before they ship.
//
//   (default)  draft the pending messages and write them
//   --check    list the pending messages, and translations missing from
//              translated-from/ (written by hand without --accept), and exit 1
//              if there are any; no network
//   --accept   record the current Spanish as the source of every existing
//              translation, after you edited translations by hand
//
// Credentials, in this order: ANTHROPIC_API_KEY, else AI_GATEWAY_API_KEY for
// the Vercel AI Gateway, else an `ant auth login` profile. TRANSLATE_MODEL
// overrides the model. Only catalog messages and the glossary are sent: never
// user data.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import Anthropic from "@anthropic-ai/sdk";

import { messagesOf } from "../src/catalog-check.ts";
import { defaultLocale, draftLocales, locales, type CatalogLocale } from "../src/locales.ts";
import {
  nestLike,
  planTranslation,
  validateDrafts,
  type FlatMessages,
  type PendingMessage,
} from "../src/translate-plan.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const messagesPath = (locale: string) => join(root, "messages", `${locale}.json`);
const snapshotPath = (locale: string) => join(root, "translated-from", `${locale}.json`);

const LANGUAGE_NAMES: Record<CatalogLocale, string> = {
  es: "Spanish",
  en: "English",
  ca: "Catalan",
  pt: "European Portuguese (Portugal)",
  fr: "French",
  it: "Italian",
  de: "German",
};
const BATCH_SIZE = 60;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    translations: {
      type: "array",
      items: {
        type: "object",
        properties: { key: { type: "string" }, translation: { type: "string" } },
        required: ["key", "translation"],
        additionalProperties: false,
      },
    },
  },
  required: ["translations"],
  additionalProperties: false,
};

const { values: args } = parseArgs({
  options: {
    check: { type: "boolean", default: false },
    accept: { type: "boolean", default: false },
    locale: { type: "string" },
  },
});

const readJson = (path: string): unknown => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});
const writeJson = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  // Keep invisible spaces (non-breaking, thin) escaped, as in es.json.
  const json = JSON.stringify(value, null, 2).replace(
    /[\u00a0\u2000-\u200f\u2028\u2029\u202f]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  writeFileSync(path, `${json}\n`);
};

const sourceCatalog = readJson(messagesPath(defaultLocale));
const source = messagesOf(sourceCatalog);

const targets: CatalogLocale[] = [...locales, ...draftLocales].filter((locale) => locale !== defaultLocale);
if (args.locale !== undefined && !(targets as string[]).includes(args.locale)) {
  console.error(`--locale must be one of: ${targets.join(", ")}`);
  process.exit(1);
}

let pendingTotal = 0;
let unrecordedTotal = 0;
for (const locale of args.locale ? [args.locale as CatalogLocale] : targets) {
  const translation = messagesOf(readJson(messagesPath(locale)));
  // Flat, keyed by dotted message keys.
  const snapshot = readJson(snapshotPath(locale)) as FlatMessages;
  const { pending, removed, unrecorded } = planTranslation(source, translation, snapshot);

  if (args.accept) {
    const accepted = Object.fromEntries(Object.keys(source).filter((key) => key in translation).map((key) => [key, source[key]]));
    writeJson(snapshotPath(locale), accepted);
    console.log(`${locale}: recorded the Spanish source of ${Object.keys(accepted).length} message(s).`);
    continue;
  }

  console.log(`${locale}: ${pending.length} message(s) to translate, ${removed.length} to remove.`);
  if (args.check) {
    for (const { key, previous } of pending) console.log(`  ${previous ? "changed" : "new"}  ${key}`);
    for (const key of removed) console.log(`  removed  ${key}`);
    for (const key of unrecorded) console.log(`  unrecorded  ${key}`);
    pendingTotal += pending.length + removed.length;
    unrecordedTotal += unrecorded.length;
    continue;
  }

  const drafted: FlatMessages = {};
  const failures: string[] = [];
  const client = createClient();
  const system = instructions(locale);
  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    const batch = pending.slice(start, start + BATCH_SIZE);
    let todo: (PendingMessage & { problem?: string })[] = batch;
    // One retry for drafts that fail the catalog check, with the problem attached.
    for (let attempt = 1; attempt <= 2 && todo.length; attempt++) {
      let drafts: FlatMessages;
      try {
        drafts = await draft(client, system, todo);
      } catch (error) {
        console.error(`${locale}: the request to Claude failed: ${(error as Error).message}`);
        const auth = !(error instanceof Anthropic.APIError) || error.status === 401;
        if (error instanceof Anthropic.AnthropicError && auth) {
          console.error("Set ANTHROPIC_API_KEY or AI_GATEWAY_API_KEY, or run `ant auth login`.");
        }
        console.error("Nothing was written.");
        process.exit(1);
      }
      const { valid, problems } = validateDrafts(source, pick(drafts, todo), { locale, sourceLocale: defaultLocale });
      Object.assign(drafted, valid);
      const missing = todo.filter(({ key }) => !(key in valid));
      const reasons = new Map(problems.map(({ key, problem }) => [key, problem]));
      todo = missing.map((item) => ({ ...item, problem: reasons.get(item.key) ?? "no translation returned" }));
      if (attempt === 2) failures.push(...todo.map(({ key, problem }) => `${key}: ${problem}`));
    }
    console.log(`  ${Math.min(start + BATCH_SIZE, pending.length)}/${pending.length}`);
  }

  const next: FlatMessages = {};
  for (const key of Object.keys(source)) {
    const text = drafted[key] ?? translation[key];
    if (text !== undefined) next[key] = text;
  }
  const nextSnapshot: FlatMessages = {};
  for (const key of Object.keys(next)) {
    // A message that failed keeps its old translation and old source, so it stays pending.
    nextSnapshot[key] = key in drafted ? source[key] : (snapshot[key] ?? source[key]);
  }
  writeJson(messagesPath(locale), nestLike(sourceCatalog, next));
  writeJson(snapshotPath(locale), nextSnapshot);

  console.log(`${locale}: wrote ${Object.keys(drafted).length} draft(s), removed ${removed.length}.`);
  if (failures.length) {
    console.error(`${locale}: ${failures.length} message(s) still need a translation:\n  ${failures.join("\n  ")}`);
    process.exitCode = 1;
  }
}

if (unrecordedTotal) {
  console.log(
    "\n`unrecorded` translations have no entry in translated-from/<locale>.json, so a later change to their Spanish" +
      " would go unnoticed. Check they match the current Spanish, then run `translate --accept` (or `translate`).",
  );
}
if (args.check && (pendingTotal || unrecordedTotal)) process.exitCode = 1;

function pick(drafts: FlatMessages, items: readonly PendingMessage[]): FlatMessages {
  return Object.fromEntries(items.filter(({ key }) => key in drafts).map(({ key }) => [key, drafts[key]]));
}

interface Client {
  anthropic: Anthropic;
  model: string;
}

function createClient(): Client {
  const model = process.env.TRANSLATE_MODEL;
  if (!process.env.ANTHROPIC_API_KEY && process.env.AI_GATEWAY_API_KEY) {
    return {
      anthropic: new Anthropic({ apiKey: process.env.AI_GATEWAY_API_KEY, baseURL: "https://ai-gateway.vercel.sh" }),
      model: model ?? "anthropic/claude-opus-5.5",
    };
  }
  // Reads ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.
  return { anthropic: new Anthropic(), model: model ?? "claude-opus-5-5" };
}

function instructions(locale: CatalogLocale): string {
  const glossary = readFileSync(join(root, "GLOSSARY.md"), "utf8");
  const language = LANGUAGE_NAMES[locale];
  return `You translate the user interface of Padelaso, an app where groups of friends log padel matches, highlights, stats and rankings, from Spanish into ${language}.

Each request is a JSON list of messages. Return one translation per message, under the same key.

Rules:
- Messages use ICU MessageFormat. Keep every {argument}, every plural/select argument and every <tag>…</tag> exactly as in the Spanish, with the same names; translate only the text around and inside them. Translate the text inside plural and select branches, and use the plural categories ${language} needs (for English: one and other).
- Follow the glossary and tone below. Where the glossary gives a term, use it.
- Keep each translation about as short as the Spanish: many messages are buttons, tabs, stat tiles and scorer labels on a phone screen.
- Keep emoji, punctuation style (… “ ” ·) and non-breaking spaces (\\u00a0) where the Spanish has them.
- When a message has "previous", the Spanish changed: update the previous translation to match the new Spanish and keep its wording where nothing changed.
- When a message has "problem", your last translation failed the catalog check for that reason: fix it.

${glossary}`;
}

async function draft(client: Client, system: string, items: readonly (PendingMessage & { problem?: string })[]): Promise<FlatMessages> {
  const request = items.map(({ key, source: spanish, previous, problem }) => ({
    key,
    spanish,
    ...(previous && { previous: { spanish: previous.source, translation: previous.translation } }),
    ...(problem && { problem }),
  }));
  const stream = client.anthropic.messages.stream({
    model: client.model,
    max_tokens: 64000,
    thinking: { type: "adaptive" },
    output_config: { effort: "high", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: JSON.stringify(request, null, 2) }],
  });
  const response = await stream.finalMessage();
  if (response.stop_reason === "refusal") throw new Error(`The model declined the request (${response.stop_details?.category ?? "no category"}).`);
  if (response.stop_reason === "max_tokens") throw new Error("The response hit max_tokens; lower BATCH_SIZE.");
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  const { translations } = JSON.parse(text) as { translations: { key: string; translation: string }[] };
  return Object.fromEntries(translations.map(({ key, translation }) => [key, translation]));
}
