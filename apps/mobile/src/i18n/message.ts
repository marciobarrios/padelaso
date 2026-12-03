import { useMemo } from "react";
import { useTranslations } from "use-intl";
import { messageWriter, type WriteMessage } from "@padelaso/i18n/message";

/**
 * Writes the messages `@padelaso/domain` returns (keys and values, MAR-318)
 * in the app's language: `const m = useMessage(); m(seasonName(season))`.
 * Plain values, such as names, come back unchanged.
 */
export function useMessage(): WriteMessage {
  const t = useTranslations();
  return useMemo(() => messageWriter(t), [t]);
}
