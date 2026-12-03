// Writes the domain's messages with the Spanish catalog, as the apps do. A
// missing key or a broken message throws instead of showing the key.

import { createTranslator } from "use-intl";

import spanish from "../messages/es.json";
import { formatMessage, type MessageDescriptor, type Translate } from "../src/message";

export const t = createTranslator({
  locale: "es",
  messages: spanish,
  onError: (error) => {
    throw error;
  },
}) as unknown as Translate;

const isMessage = (value: unknown): value is MessageDescriptor =>
  typeof value === "object" && value !== null && typeof (value as { key?: unknown }).key === "string";

/** `value` with every message inside it (in objects, arrays and maps) written in Spanish. */
export function write(value: unknown): unknown {
  if (isMessage(value)) return formatMessage(t, value);
  if (Array.isArray(value)) return value.map(write);
  if (value instanceof Map) return new Map([...value].map(([key, inner]) => [key, write(inner)]));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, write(inner)]));
  }
  return value;
}
