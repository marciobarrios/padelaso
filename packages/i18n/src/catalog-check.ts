// Checks the message catalogs against the Spanish source. Used by
// `scripts/check-messages.ts`; not exported to the apps.

import {
  parse,
  TYPE,
  type MessageFormatElement,
} from "@formatjs/icu-messageformat-parser";

export interface CatalogProblem {
  locale: string;
  /** Dotted message key, or "" for a problem with the whole file. */
  key: string;
  problem: string;
}

export interface CheckResult {
  problems: CatalogProblem[];
  /** Spanish keys each translation doesn't have yet. */
  missing: Record<string, string[]>;
}

export interface CheckOptions {
  sourceLocale: string;
  /**
   * Report missing translations as problems instead of only listing them: for
   * every translation (true) or only for the listed locales.
   */
  requireComplete?: boolean | readonly string[];
}

/**
 * Checks parsed catalogs, keyed by locale. Every message must parse as ICU
 * MessageFormat. A translation may not have keys the source doesn't, and each
 * of its messages must use the same arguments and rich-text tags as the source
 * message.
 */
export function checkCatalogs(
  catalogs: Readonly<Record<string, unknown>>,
  { sourceLocale, requireComplete = false }: CheckOptions,
): CheckResult {
  const problems: CatalogProblem[] = [];
  const missing: Record<string, string[]> = {};
  const report = (locale: string, key: string, problem: string) =>
    problems.push({ locale, key, problem });

  const flat: Record<string, Map<string, Entry>> = {};
  for (const [locale, catalog] of Object.entries(catalogs)) {
    flat[locale] = flatten(catalog, (key, problem) => report(locale, key, problem));
  }

  const source = flat[sourceLocale];
  if (!source) {
    report(sourceLocale, "", "the source catalog is missing");
    return { problems, missing };
  }

  const sourcePlaceholders = new Map<string, string[]>();
  for (const [key, message] of source) {
    if (message === NAMESPACE) continue;
    const placeholders = placeholdersOf(message, (problem) =>
      report(sourceLocale, key, problem),
    );
    if (placeholders) sourcePlaceholders.set(key, placeholders);
  }

  for (const [locale, entries] of Object.entries(flat)) {
    if (locale === sourceLocale) continue;
    for (const [key, entry] of entries) {
      const sourceEntry = source.get(key);
      if (sourceEntry === undefined) {
        report(locale, key, `not in ${sourceLocale}`);
      } else if ((entry === NAMESPACE) !== (sourceEntry === NAMESPACE)) {
        const kind = sourceEntry === NAMESPACE ? "a namespace" : "a message";
        report(locale, key, `must be ${kind}, as in ${sourceLocale}`);
      } else if (entry !== NAMESPACE) {
        const placeholders = placeholdersOf(entry, (problem) => report(locale, key, problem));
        const expected = sourcePlaceholders.get(key);
        if (placeholders && expected && !sameList(placeholders, expected)) {
          report(
            locale,
            key,
            `uses ${describe(placeholders)}; ${sourceLocale} uses ${describe(expected)}`,
          );
        }
      }
    }
    const absent = [...source]
      .filter(([key, entry]) => entry !== NAMESPACE && typeof entries.get(key) !== "string")
      .map(([key]) => key);
    missing[locale] = absent;
    if (requireComplete === true || (requireComplete && requireComplete.includes(locale))) {
      for (const key of absent) report(locale, key, "missing translation");
    }
  }

  return { problems, missing };
}

/**
 * The messages of a catalog as a flat map of dotted keys to text, in catalog
 * order. Malformed entries are skipped; `checkCatalogs` reports them.
 */
export function messagesOf(catalog: unknown): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const [key, entry] of flatten(catalog, () => {})) {
    if (entry !== NAMESPACE) messages[key] = entry;
  }
  return messages;
}

/** Marks a namespace (an object of messages) among the flattened entries. */
const NAMESPACE = null;
type Entry = string | typeof NAMESPACE;

/**
 * Flattens nested namespaces into dotted keys: a message maps to its text, a
 * namespace to NAMESPACE. Reports malformed entries.
 */
function flatten(
  catalog: unknown,
  report: (key: string, problem: string) => void,
): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  if (!isPlainObject(catalog)) {
    report("", "the catalog must be a JSON object");
    return entries;
  }
  const walk = (node: Record<string, unknown>, prefix: string) => {
    for (const [name, value] of Object.entries(node)) {
      const key = prefix ? `${prefix}.${name}` : name;
      if (name === "" || name.includes(".")) {
        // next-intl reads dots as namespace separators.
        report(key, "keys must be non-empty and contain no dots");
      } else if (typeof value === "string") {
        entries.set(key, value);
      } else if (isPlainObject(value)) {
        entries.set(key, NAMESPACE);
        walk(value, key);
      } else {
        report(key, "must be a message string or a namespace object");
      }
    }
  };
  walk(catalog, "");
  return entries;
}

/**
 * Sorted argument names (`count`) and rich-text tags (`<b>`) in a message, or
 * undefined when it doesn't parse.
 */
function placeholdersOf(
  message: string,
  report: (problem: string) => void,
): string[] | undefined {
  let ast: MessageFormatElement[];
  try {
    ast = parse(message);
  } catch (error) {
    report(`doesn't parse as ICU MessageFormat: ${(error as Error).message}`);
    return undefined;
  }
  const found = new Set<string>();
  const visit = (elements: MessageFormatElement[]) => {
    for (const element of elements) {
      switch (element.type) {
        case TYPE.argument:
        case TYPE.number:
        case TYPE.date:
        case TYPE.time:
          found.add(`{${element.value}}`);
          break;
        case TYPE.select:
        case TYPE.plural:
          found.add(`{${element.value}}`);
          for (const option of Object.values(element.options)) visit(option.value);
          break;
        case TYPE.tag:
          found.add(`<${element.value}>`);
          visit(element.children);
          break;
        default:
          break;
      }
    }
  };
  visit(ast);
  return [...found].sort();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function describe(placeholders: readonly string[]): string {
  return placeholders.length ? placeholders.join(" ") : "no placeholders";
}
