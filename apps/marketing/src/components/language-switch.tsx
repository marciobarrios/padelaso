"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

const link =
  "inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus";

/** Links to this page in the other languages; the current one is plain text. */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const t = useTranslations("common.language");
  const locale = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t("label")} className={`flex items-center gap-2 ${className}`}>
      {routing.locales.map((language, index) => (
        <span className="flex items-center gap-2" key={language}>
          {index > 0 && <span aria-hidden="true">·</span>}
          {language === locale ? (
            <span className="font-[750] text-ink" lang={language} aria-current="page">
              {t(language)}
            </span>
          ) : (
            <Link className={link} href={pathname} locale={language} hrefLang={language} lang={language}>
              {t(language)}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}
