import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalList, LegalPage, LegalSection } from "@/components/legal-page";
import { richTags } from "@/components/rich-text";
import { type LocaleParams, pageMetadata, resolveLocale } from "@/i18n/metadata";

export async function generateMetadata({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "terms" });
  return pageMetadata({
    pathname: "/terminos",
    locale,
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

// The English version is a translation of this legal text: change both together.
export default async function TermsPage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("terms");
  const { privacy, email } = richTags;

  return (
    <LegalPage title={t("title")} updated={t("updated")} intro={t("intro")}>
      <LegalSection id="servicio" heading={t("service.heading")}>
        <p>{t("service.body")}</p>
        <p>{t("service.price")}</p>
      </LegalSection>

      <LegalSection id="cuenta" heading={t("account.heading")}>
        <p>{t("account.body")}</p>
        <p>{t("account.age")}</p>
      </LegalSection>

      <LegalSection id="contenido" heading={t("content.heading")}>
        <p>{t("content.responsibility")}</p>
        <p>{t("content.ownership")}</p>
        <p>{t("content.shared")}</p>
      </LegalSection>

      <LegalSection id="normas" heading={t("rules.heading")}>
        <p>{t("rules.intro")}</p>
        <LegalList>
          <li>{t("rules.illegal")}</li>
          <li>{t("rules.impersonate")}</li>
          <li>{t("rules.abuse")}</li>
        </LegalList>
      </LegalSection>

      <LegalSection id="asistentes" heading={t("assistants.heading")}>
        <p>{t.rich("assistants.body", { privacy })}</p>
      </LegalSection>

      <LegalSection id="disponibilidad" heading={t("availability.heading")}>
        <p>{t("availability.body")}</p>
        <p>{t("availability.shutdown")}</p>
      </LegalSection>

      <LegalSection id="responsabilidad" heading={t("liability.heading")}>
        <p>{t("liability.body")}</p>
      </LegalSection>

      <LegalSection id="cierre" heading={t("termination.heading")}>
        <p>{t("termination.body")}</p>
      </LegalSection>

      <LegalSection id="privacidad" heading={t("privacy.heading")}>
        <p>{t.rich("privacy.body", { privacy })}</p>
      </LegalSection>

      <LegalSection id="cambios" heading={t("changes.heading")}>
        <p>{t("changes.body")}</p>
      </LegalSection>

      <LegalSection id="ley" heading={t("law.heading")}>
        <p>{t("law.body")}</p>
        <p>{t.rich("law.contact", { email })}</p>
      </LegalSection>
    </LegalPage>
  );
}
