import { useCallback } from "react";
import { useTranslations } from "use-intl";
import { formatMessage, type MessageArgument, type Translate } from "@padelaso/i18n/message";

export type WriteMessage = (message: MessageArgument) => string;

/**
 * Writes the messages `@padelaso/domain` returns (keys and values, MAR-318)
 * in the app's language: `const m = useMessage(); m(seasonName(season))`.
 * Plain values, such as names, come back unchanged.
 */
export function useMessage(): WriteMessage {
  const t = useTranslations() as unknown as Translate;
  return useCallback((message: MessageArgument) => formatMessage(t, message), [t]);
}
