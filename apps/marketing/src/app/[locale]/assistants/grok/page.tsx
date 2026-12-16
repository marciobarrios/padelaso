import { getTranslations, setRequestLocale } from "next-intl/server";
import { richTags } from "@/components/rich-text";
import { type LocaleParams, resolveLocale } from "@/i18n/metadata";
import { CopyUrl } from "../copy-url";
import {
  ExamplesSection,
  GuideOutro,
  GuidePage,
  guideMetadata,
  mcpUrl,
  PermissionSection,
} from "../guide-parts";

const client = "Grok Bot";

export async function generateMetadata({ params }: LocaleParams) {
  return guideMetadata("/assistants/grok", await resolveLocale(params), client);
}

// Keep in sync with "Connecting Grok Bot" and the Cursor callback policy in apps/app/MCP.md (MAR-156).
// Grok Bot connects through Cursor's connector backend, so Padelaso's consent page and
// Integraciones settings may show it as "Cursor".
export default async function GrokGuidePage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("grok");
  const guides = await getTranslations("guides");
  const { strong, settings } = richTags;

  return (
    <GuidePage
      client={client}
      updated={t("updated")}
      requirements={[t("requirements.noSecret"), t.rich("requirements.cursor", { strong })]}
    >
      <section aria-labelledby="pasos">
        <h2 id="pasos">{guides("howToConnect")}</h2>
        <p>{t("buttonsNote")}</p>
        <ol className="l-steps-list">
          <li>{t.rich("steps.open", { strong })}</li>
          <li>
            <p>{t.rich("steps.url", { strong })}</p>
            <CopyUrl url={mcpUrl} />
          </li>
          <li>{t.rich("steps.empty", { strong })}</li>
          <li>{t.rich("steps.connect", { strong })}</li>
          <li>{t("steps.use")}</li>
        </ol>
        <p>{guides("connectOnce")}</p>
      </section>

      <PermissionSection client={client} />

      <ExamplesSection />

      <GuideOutro
        disconnect={t.rich("disconnect", { strong, settings })}
        trouble={[t.rich("trouble.cannotConnect", { strong }), t.rich("trouble.staleTools", { strong })]}
      />
    </GuidePage>
  );
}
