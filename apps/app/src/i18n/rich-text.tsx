import type { ReactNode } from "react";

/**
 * Inline formatting tags for `t.rich`: a message like
 * `"Pulsa <strong>Listo</strong>"` renders the tag as the element of the
 * same name.
 */
export const richText = {
  strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
  em: (chunks: ReactNode) => <em>{chunks}</em>,
  code: (chunks: ReactNode) => <code>{chunks}</code>,
};
