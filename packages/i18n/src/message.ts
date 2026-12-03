// Turns the messages `@padelaso/domain` returns (a catalog key and its values,
// MAR-318) into text, with any translator: next-intl on the web and in MCP
// tools, use-intl in the native app. A value can be a message of its own
// («Temporada {season}» with season «T{quarter} {year}»): it is written first.
// The type is structural, so this package doesn't depend on the domain.

/** A catalog key and its values, as `@padelaso/domain/message` builds them. */
export interface MessageDescriptor {
  key: string;
  values?: Readonly<Record<string, MessageArgument>>;
}

/** Data (a name, a number) or another message. */
export type MessageArgument = string | number | MessageDescriptor;

/** A translator's `t` as this file calls it, with any key. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * Any translator's `t`: next-intl's and use-intl's take only their catalog's
 * keys. The domain's keys are checked by the catalog tests instead.
 */
export type AnyTranslate = (key: never, values?: never) => string;

/** Writes a message (or a plain value) as text. */
export type WriteMessage = (message: MessageArgument) => string;

/** The text of `message` (or of a plain value, as a name, unchanged). */
export function formatMessage(t: Translate, message: MessageArgument): string {
  if (typeof message !== "object") return String(message);
  if (!message.values) return t(message.key);
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(message.values)) {
    values[name] = typeof value === "object" ? formatMessage(t, value) : value;
  }
  return t(message.key, values);
}

/** A writer bound to `t`: `const write = messageWriter(t); write(seasonName(season))`. */
export function messageWriter(t: AnyTranslate): WriteMessage {
  return (message) => formatMessage(t as unknown as Translate, message);
}
