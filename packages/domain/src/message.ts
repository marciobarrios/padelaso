// Text the apps show, as a key in the shared message catalog
// (`@padelaso/i18n`) and the values it needs (MAR-318). The domain never holds
// the wording: web, native and MCP turn a message into text in the reader's
// language with `formatMessage` from `@padelaso/i18n/message`.

/** A catalog key, as `seasons.oneWinGap`, and its values. */
export interface Message {
  key: string;
  values?: Record<string, MessageValue>;
}

/** A value inside a message: data (a name, a number) or another message. */
export type MessageValue = string | number | Message;

export const message = (key: string, values?: Record<string, MessageValue>): Message =>
  values ? { key, values } : { key };

/** `remate_red` → `remateRed`: catalog keys are camelCase. */
export const messageKeyOf = (code: string) => code.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());
