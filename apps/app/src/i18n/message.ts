// Writes the messages `@padelaso/domain` returns (keys and values, MAR-318) in
// the page's language. In a component: `const m = useMessage(); m(seasonName(season))`.
// Outside a render (route handlers, MCP tools), use `messageWriter` from
// `./translator`.

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { formatMessage, type MessageArgument, type Translate } from "@padelaso/i18n/message";

export type WriteMessage = (message: MessageArgument) => string;

/** The domain's messages (and plain values, such as names, unchanged) as text. */
export function useMessage(): WriteMessage {
  const t = useTranslations() as unknown as Translate;
  return useCallback((message: MessageArgument) => formatMessage(t, message), [t]);
}
