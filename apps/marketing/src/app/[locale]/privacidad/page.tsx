import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalList, LegalPage, LegalSection } from "@/components/legal-page";
import { richTags } from "@/components/rich-text";
import { type LocaleParams, pageMetadata, resolveLocale } from "@/i18n/metadata";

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

// The English version is a translation of this legal text: change both together.
// The app stores and the OAuth consent screen link here, so keep the URL.
export default async function PrivacyPage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("privacy");
  const { chatgpt, settings, email } = richTags;

  return (
    <LegalPage title={t("title")} updated={t("updated")} intro={t("intro")}>
      <LegalSection id="responsable" heading={t("controller.heading")}>
        <p>{t.rich("controller.body", { email })}</p>
      </LegalSection>

      <LegalSection id="datos" heading={t("data.heading")}>
        <LegalList>
          <li>{t("data.account")}</li>
          <li>{t("data.groups")}</li>
          <li>{t("data.players")}</li>
          <li>{t("data.preferences")}</li>
          <li>{t("data.technical")}</li>
          <li>{t("data.errors")}</li>
          <li>{t("data.analytics")}</li>
        </LegalList>
      </LegalSection>

      <LegalSection id="usos" heading={t("uses.heading")}>
        <LegalList>
          <li>{t("uses.service")}</li>
          <li>{t("uses.operate")}</li>
          <li>{t("uses.assistants")}</li>
        </LegalList>
        <p>{t("uses.never")}</p>
      </LegalSection>

      <LegalSection id="visibilidad" heading={t("visibility.heading")}>
        <p>{t("visibility.groups")}</p>
        <p>{t("visibility.private")}</p>
      </LegalSection>

      <LegalSection id="proveedores" heading={t("providers.heading")}>
        <p>{t("providers.list")}</p>
        <p>{t("providers.transfers")}</p>
      </LegalSection>

      <LegalSection id="conservacion" heading={t("retention.heading")}>
        <p>{t("retention.account")}</p>
        <p>{t("retention.history")}</p>
        <p>{t("retention.logs")}</p>
      </LegalSection>

      <LegalSection id="derechos" heading={t("rights.heading")}>
        <p>{t("rights.list")}</p>
        <p>{t("rights.delete")}</p>
        <p>{t.rich("rights.contact", { email })}</p>
        <p>{t("rights.complaint")}</p>
      </LegalSection>

      <LegalSection id="cookies" heading={t("cookies.heading")}>
        <p>{t("cookies.body")}</p>
      </LegalSection>

      <LegalSection id="menores" heading={t("minors.heading")}>
        <p>{t("minors.body")}</p>
      </LegalSection>

      <LegalSection id="asistentes" heading={t("assistants.heading")}>
        <p>{t("assistants.intro")}</p>

        <LegalSection id="clientes" level={3} heading={t("clients.heading")}>
          <p>{t.rich("clients.intro", { chatgpt })}</p>
          <LegalList>
            <li>{t("clients.read")}</li>
            <li>{t("clients.record")}</li>
            <li>{t("clients.addEvents")}</li>
            <li>{t("clients.removeEvent")}</li>
            <li>{t("clients.fix")}</li>
            <li>{t("clients.limits")}</li>
          </LegalList>
          <p>{t("clients.identity")}</p>
        </LegalSection>

        <LegalSection id="proveedor" level={3} heading={t("provider.heading")}>
          <p>{t("provider.responses")}</p>
          <p>{t("provider.revoke")}</p>
        </LegalSection>

        <LegalSection id="revocar" level={3} heading={t("revoke.heading")}>
          <p>{t("revoke.client")}</p>
          <p>{t.rich("revoke.padelaso", { settings })}</p>
          <p>{t("revoke.effect")}</p>
        </LegalSection>

        <LegalSection id="registros" level={3} heading={t("logs.heading")}>
          <p>{t("logs.what")}</p>
          <p>{t("logs.notIncluded")}</p>
          <p>{t("logs.sentry")}</p>
        </LegalSection>
      </LegalSection>

      <LegalSection id="cambios" heading={t("changes.heading")}>
        <p>{t("changes.body")}</p>
      </LegalSection>
    </LegalPage>
  );
}
