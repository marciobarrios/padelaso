import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { bricolage, jetbrainsMono } from "./_landing/fonts";
import { SiteNav } from "./_landing/site";
import "./_landing/landing.css";

export default function NotFound() {
  const t = useTranslations("common");
  return (
    <main className={`landing ${bricolage.variable} ${jetbrainsMono.variable}`}>
      <div className="l-hero l-lost">
        <div className="l-wrap">
          <SiteNav />
          <div className="l-lost-body">
            <p className="l-display l-lost-code" aria-hidden="true">
              <span className="l-stamp">404</span>
            </p>
            <h1 className="l-display l-lost-title l-in">{t("notFound")}</h1>
            <div className="l-ctas l-in">
              <Link href="/" className="l-btn l-btn-solid l-btn-back">
                <ArrowLeft aria-hidden="true" size={20} strokeWidth={2.75} />
                {t("backHome")}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
