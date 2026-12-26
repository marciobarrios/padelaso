import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { resolveLocale } from "@/i18n/metadata";

// No paths at build time. Each unknown path renders once and is then cached, so
// scanners that ask for the same missing files don't run a function every time.
export function generateStaticParams() {
  return [];
}

// Unknown paths 404 inside the [locale] layout, so the page keeps its
// language, fonts and styles.
export default async function CatchAll({ params }: PageProps<"/[locale]/[...rest]">) {
  setRequestLocale(await resolveLocale(params));
  notFound();
}
