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

/**
 * A translator's `t`, as next-intl's and use-intl's. Their keys are typed by
 * each app's catalog, so pass yours with a cast: the domain's keys are checked
 * by the catalog tests instead.
 */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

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
