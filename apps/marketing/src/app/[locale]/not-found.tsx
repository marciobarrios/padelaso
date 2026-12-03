import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { linkClass } from "@/components/rich-text";

export default function NotFound() {
  const t = useTranslations("common");
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink sm:px-8 sm:py-16">
      <p className="font-pixel text-[clamp(66px,12vw,112px)] leading-none tracking-[-0.065em]">404</p>
      <h1 className="mt-6 font-pixel text-3xl leading-tight tracking-tight">{t("notFound")}</h1>
      <Link href="/" className={`${linkClass} mt-6 inline-flex min-h-11 items-center`}>
        {t("backHome")}
      </Link>
    </main>
  );
}
