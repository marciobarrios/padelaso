// Writes the messages `@padelaso/domain` returns (keys and values, MAR-318) in
// the page's language. In a component: `const m = useMessage(); m(seasonName(season))`.
// Outside a render (route handlers, MCP tools), use `getMessageWriter` from
// `./translator`.

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { messageWriter, type WriteMessage } from "@padelaso/i18n/message";

export type { WriteMessage };

/** The domain's messages (and plain values, such as names, unchanged) as text. */
export function useMessage(): WriteMessage {
  const t = useTranslations();
  return useMemo(() => messageWriter(t), [t]);
}
