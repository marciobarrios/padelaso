import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

export const linkClass =
  "underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus";

type Chunks = (chunks: ReactNode) => ReactNode;

/** A rich-text tag that links its text to an outside page. */
export const externalLink = (href: string): Chunks =>
  function ExternalLink(chunks) {
    return <a href={href} className={linkClass}>{chunks}</a>;
  };

/** Tags the catalog's rich-text messages share. Each message uses only some of them. */
export const richTags = {
  strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
  app: externalLink("https://app.padelaso.com"),
  settings: externalLink("https://app.padelaso.com/settings"),
  privacy: (chunks: ReactNode) => <Link href="/privacy" className={linkClass}>{chunks}</Link>,
  terms: (chunks: ReactNode) => <Link href="/terms" className={linkClass}>{chunks}</Link>,
  assistants: (chunks: ReactNode) => <Link href="/assistants" className={linkClass}>{chunks}</Link>,
  chatgpt: (chunks: ReactNode) => <Link href="/assistants/chatgpt" className={linkClass}>{chunks}</Link>,
  email: externalLink("mailto:privacidad@padelaso.com"),
};
