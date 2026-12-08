// What the drafting script (`scripts/translate.ts`) has to translate, and how
// it writes the result back. No network here, so it can be tested.

import { checkCatalogs, type CatalogProblem } from "./catalog-check.ts";

/** Dotted message key → message text. */
export type FlatMessages = Record<string, string>;

export interface PendingMessage {
  key: string;
  /** The Spanish message to translate. */
  source: string;
  /** The current translation, when the Spanish changed after it was drafted. */
  previous?: { source: string; translation: string };
}

export interface TranslationPlan {
  /** New messages, and messages whose Spanish changed since they were translated. */
  pending: PendingMessage[];
  /** Translated keys that Spanish no longer has. */
  removed: string[];
  /**
   * Translated keys with no snapshot entry: written by hand without
   * `translate --accept`, so a later change to their Spanish would go unnoticed.
   */
  unrecorded: string[];
}

/**
 * Compares the Spanish source with a translation and the snapshot of the
 * Spanish each translated message was drafted from. A message is pending when
 * it has no translation, or when its Spanish differs from the snapshot. A
 * translation with no snapshot entry isn't pending (it isn't redrafted) but
 * is listed as unrecorded.
 */
export function planTranslation(
  source: FlatMessages,
  translation: FlatMessages,
  snapshot: FlatMessages,
): TranslationPlan {
  const pending: PendingMessage[] = [];
  const unrecorded: string[] = [];
  for (const [key, text] of Object.entries(source)) {
    const current = translation[key];
    if (current === undefined) {
      pending.push({ key, source: text });
    } else if (!(key in snapshot)) {
      unrecorded.push(key);
    } else if (snapshot[key] !== text) {
      pending.push({ key, source: text, previous: { source: snapshot[key], translation: current } });
    }
  }
  const removed = Object.keys(translation).filter((key) => !(key in source));
  return { pending, removed, unrecorded };
}

/**
 * Builds a nested catalog with the source catalog's key order, holding only
 * the keys `messages` has.
 */
export function nestLike(sourceCatalog: unknown, messages: FlatMessages): Record<string, unknown> {
  const walk = (node: unknown, prefix: string): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    if (typeof node !== "object" || node === null) return out;
    for (const [name, value] of Object.entries(node)) {
      const key = prefix ? `${prefix}.${name}` : name;
      if (typeof value === "string") {
        if (key in messages) out[name] = messages[key];
      } else {
        const child = walk(value, key);
        if (Object.keys(child).length) out[name] = child;
      }
    }
    return out;
  };
  return walk(sourceCatalog, "");
}

/**
 * Splits drafted translations into those that pass the catalog check against
 * their source message (valid ICU, same arguments and tags) and the problems
 * of the rest. Drafts for keys the source doesn't have are rejected.
 */
export function validateDrafts(
  source: FlatMessages,
  drafts: FlatMessages,
  { locale, sourceLocale }: { locale: string; sourceLocale: string },
): { valid: FlatMessages; problems: CatalogProblem[] } {
  const keys = Object.keys(drafts).filter((key) => key in source);
  const pick = (messages: FlatMessages) => unflatten(Object.fromEntries(keys.map((key) => [key, messages[key]])));
  const { problems } = checkCatalogs(
    { [sourceLocale]: pick(source), [locale]: pick(drafts) },
    { sourceLocale },
  );
  for (const key of Object.keys(drafts)) {
    if (!(key in source)) problems.push({ locale, key, problem: `not in ${sourceLocale}` });
  }
  const failed = new Set(problems.map((problem) => problem.key));
  const valid = Object.fromEntries(keys.filter((key) => !failed.has(key)).map((key) => [key, drafts[key]]));
  return { valid, problems };
}

function unflatten(messages: FlatMessages): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [key, text] of Object.entries(messages)) {
    const parts = key.split(".");
    let node = root;
    for (const part of parts.slice(0, -1)) node = (node[part] ??= {}) as Record<string, unknown>;
    node[parts.at(-1)!] = text;
  }
  return root;
}
