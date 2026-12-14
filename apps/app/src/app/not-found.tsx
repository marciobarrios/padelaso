import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Ball } from "@/components/layout/ball";

export default async function NotFound() {
  const t = await getTranslations("cards.landing");
  return (
    <main className="court-cover flex min-h-dvh flex-col items-center justify-center gap-6 px-4">
      <Ball size={96} />
      <h1>404</h1>
      <Link href="/" className="rounded-xl border-[3px] border-ink bg-sun px-6 py-3 font-bold text-ink shadow-print">{t("goToApp")}</Link>
    </main>
  );
}
