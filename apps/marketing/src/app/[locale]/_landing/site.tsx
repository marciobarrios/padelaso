import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { LanguageMenu } from "@/components/language-menu";
import { linkClass, richTags } from "@/components/rich-text";
import { getPathname, Link } from "@/i18n/navigation";
import { appleAppStoreId, appleAppStoreUrl } from "@/apple-app-store";
import { BallLogo } from "./ball-logo";

export const appUrl = "https://app.padelaso.com";

export function AppLink({ children, variant = "solid" }: { children: ReactNode; variant?: "solid" | "ghost" }) {
  return (
    <a className={`l-btn l-btn-${variant}`} href={appUrl}>
      {children}
      <ArrowUpRight aria-hidden="true" size={20} strokeWidth={2.75} />
    </a>
  );
}

/**
 * The nav on the cobalt header of every page. On the home page its links jump
 * to the sections below and the ball rolls in; elsewhere they lead back to
 * those sections and the ball just waits for a hover.
 */
export function SiteNav({ home = false, current }: { home?: boolean; current?: "assistants" }) {
  const t = useTranslations("home");
  const locale = useLocale();
  const root = home ? "" : getPathname({ href: "/", locale });

  return (
    <nav className="l-nav" aria-label={t("navLabel")}>
      <BallLogo label={t("brandLabel")} href={home ? "#inicio" : root} rollIn={home} />
      <div className="l-links">
        <a className="l-nav-section" href={`${root}#como-funciona`}>
          {t("nav.howItWorks")}
        </a>
        <Link
          className="l-nav-section"
          href="/assistants"
          aria-current={current === "assistants" ? "page" : undefined}
        >
          {t("nav.assistants")}
        </Link>
        <a className="l-nav-section" href={`${root}#preguntas`}>
          {t("nav.faq")}
        </a>
        <LanguageMenu />
        <a className="l-open" href={appUrl}>
          {t("openApp")}
        </a>
      </div>
    </nav>
  );
}

/** App Store download, shown only once the iOS app has a store ID. */
function AppStoreLink() {
  const t = useTranslations("home");
  const id = appleAppStoreId();
  if (!id) return null;
  return (
    <a className={linkClass} href={appleAppStoreUrl(id)}>{t("downloadApp")}</a>
  );
}

/** The sky-blue close of every page: a last call to open the app, then the footer. */
export function Closing({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("home");
  return (
    <section className={`l-cta${compact ? " l-cta-compact" : ""}`} aria-labelledby="cta-title">
      <div className="l-wrap">
        <p className="l-kicker l-reveal">{t("cta.eyebrow")}</p>
        <h2 className="l-display l-reveal" id="cta-title">
          {t("cta.titleLine1")}
          <br />
          {t("cta.titleLine2")}
        </h2>
        <div className="l-ctas l-reveal">
          <AppLink>{t("cta.button")}</AppLink>
        </div>
        <footer className="l-foot">
          <p>{t.rich("footer", { privacy: richTags.privacy, terms: richTags.terms })}</p>
          <AppStoreLink />
          <p>© {new Date().getFullYear()} Padelaso</p>
        </footer>
      </div>
    </section>
  );
}
