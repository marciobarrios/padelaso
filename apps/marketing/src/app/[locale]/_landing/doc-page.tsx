import type { CSSProperties, ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { AppBackLink } from "../assistants/from-app";
import { DocContents } from "./doc-contents";
import { bricolage, jetbrainsMono } from "./fonts";
import { Closing, SiteNav } from "./site";
import "./landing.css";

/**
 * The shell of the reading pages (assistant guides, privacy, terms): the
 * landing's cobalt header with the page title, a contents rail beside the
 * text, and the landing's closing. Sections are `<section>`s with an `<h2 id>`
 * directly inside the article; the rail lists and numbers them.
 */
export function DocPage({
  kicker,
  title,
  lead,
  updated,
  current,
  children,
}: {
  kicker?: string;
  title: string;
  lead?: ReactNode;
  updated?: string;
  current?: "assistants";
  children: ReactNode;
}) {
  const t = useTranslations("common");
  return (
    <main className={`landing l-doc ${bricolage.variable} ${jetbrainsMono.variable}`}>
      <header className="l-hero l-doc-hero">
        <div className="l-wrap">
          <SiteNav current={current} />
          {/* eslint-disable-next-line @next/next/no-img-element -- decorative, already sized */}
          <img className="l-doc-ball" src="/brand/padelaso-ball-400.webp" width={400} height={400} alt="" />
          <div className="l-doc-head">
            <AppBackLink className="l-back l-in">
              <ArrowLeft aria-hidden="true" size={16} strokeWidth={2.75} />
              {t("backHome")}
            </AppBackLink>
            {kicker && (
              <p className="l-kicker l-in" style={{ "--d": "40ms" } as CSSProperties}>
                {kicker}
              </p>
            )}
            <h1 className="l-display l-doc-title l-in" style={{ "--d": "120ms" } as CSSProperties}>
              {title}
            </h1>
            {lead && (
              <p className="l-doc-lead l-in" style={{ "--d": "220ms" } as CSSProperties}>
                {lead}
              </p>
            )}
            {updated && (
              <p className="l-doc-updated l-in" style={{ "--d": "300ms" } as CSSProperties}>
                {updated}
              </p>
            )}
          </div>
        </div>
      </header>
      <div className="l-wrap l-doc-body">
        <DocContents label={t("onThisPage")} />
        <article className="l-prose">{children}</article>
      </div>
      <Closing compact />
    </main>
  );
}
