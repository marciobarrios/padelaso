"use client";

import { Check, Globe } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useRef } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

const menuId = "language-menu";

/**
 * The nav's language picker: a globe that opens links to this page in every
 * language. A native popover, so it opens without JavaScript, closes on Escape
 * or an outside tap, and isn't clipped by the header.
 */
export function LanguageMenu() {
  const t = useTranslations("common.language");
  const locale = useLocale();
  const menu = useRef<HTMLDivElement>(null);
  const close = () => menu.current?.hidePopover();

  return (
    <div className="l-lang">
      <button className="l-lang-button" type="button" popoverTarget={menuId}>
        <Globe aria-hidden="true" size={20} strokeWidth={2.25} />
        <span className="sr-only">{t("label")}</span>
        <span className="l-lang-code">{locale.toUpperCase()}</span>
      </button>
      <div className="l-lang-menu" id={menuId} popover="auto" ref={menu}>
        <Suspense fallback={<LanguageLinks fromApp={false} onSelect={close} />}>
          <LanguageLinksWithFlag onSelect={close} />
        </Suspense>
      </div>
    </div>
  );
}

// The app opens the assistant guides with `?from=app` so their back link
// returns to its settings (see from-app.tsx); switching language keeps it.
function LanguageLinksWithFlag({ onSelect }: { onSelect: () => void }) {
  return <LanguageLinks fromApp={useSearchParams().get("from") === "app"} onSelect={onSelect} />;
}

function LanguageLinks({ fromApp, onSelect }: { fromApp: boolean; onSelect: () => void }) {
  const t = useTranslations("common.language");
  const locale = useLocale();
  const pathname = usePathname();
  const href = fromApp ? { pathname, query: { from: "app" } } : pathname;

  return (
    <ul aria-label={t("label")}>
      {routing.locales.map((language) => (
        <li key={language}>
          <Link
            href={href}
            locale={language}
            hrefLang={language}
            lang={language}
            aria-current={language === locale ? "true" : undefined}
            onClick={onSelect}
          >
            {t(language)}
            {language === locale && <Check aria-hidden="true" size={18} strokeWidth={3} />}
          </Link>
        </li>
      ))}
    </ul>
  );
}
