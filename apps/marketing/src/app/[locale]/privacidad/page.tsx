import { getTranslations, setRequestLocale } from "next-intl/server";
import { richTags } from "@/components/rich-text";
import { type LocaleParams, pageMetadata, resolveLocale } from "@/i18n/metadata";
import { GuideTopBar } from "../asistentes/guide-parts";

export async function generateMetadata({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "privacy" });
  return pageMetadata({
    pathname: "/privacidad",
    locale,
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

const heading = "font-pixel text-2xl leading-tight tracking-tight";

// The English version is a translation of this legal text: change both together.
export default async function PrivacyPage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("privacy");
  const { chatgpt, settings } = richTags;

  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink sm:px-8 sm:py-16">
      <GuideTopBar />
      <article className="mt-8 space-y-10 text-base leading-relaxed">
        <header className="space-y-4">
          <h1 className="font-pixel text-4xl leading-tight tracking-tight sm:text-5xl">{t("title")}</h1>
          <p className="text-sm text-ink-soft">{t("updated")}</p>
          <p>{t("intro")}</p>
        </header>

        <section aria-labelledby="clientes" className="space-y-4">
          <h2 id="clientes" className={heading}>{t("clients.heading")}</h2>
          <p>{t.rich("clients.intro", { chatgpt })}</p>
          <ul className="list-disc space-y-3 pl-6">
            <li>{t("clients.read")}</li>
            <li>{t("clients.record")}</li>
            <li>{t("clients.addEvents")}</li>
            <li>{t("clients.removeEvent")}</li>
            <li>{t("clients.fix")}</li>
            <li>{t("clients.limits")}</li>
          </ul>
          <p>{t("clients.identity")}</p>
        </section>

        <section aria-labelledby="proveedor" className="space-y-4">
          <h2 id="proveedor" className={heading}>{t("provider.heading")}</h2>
          <p>{t("provider.responses")}</p>
          <p>{t("provider.revoke")}</p>
        </section>

        <section aria-labelledby="revocar" className="space-y-4">
          <h2 id="revocar" className={heading}>{t("revoke.heading")}</h2>
          <p>{t("revoke.client")}</p>
          <p>{t.rich("revoke.padelaso", { settings })}</p>
          <p>{t("revoke.effect")}</p>
        </section>

        <section aria-labelledby="registros" className="space-y-4">
          <h2 id="registros" className={heading}>{t("logs.heading")}</h2>
          <p>{t("logs.what")}</p>
          <p>{t("logs.notIncluded")}</p>
          <p>{t("logs.sentry")}</p>
        </section>
      </article>
    </main>
  );
}
