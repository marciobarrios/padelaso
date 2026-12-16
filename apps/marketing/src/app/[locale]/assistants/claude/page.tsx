import { getTranslations, setRequestLocale } from "next-intl/server";
import { externalLink, richTags } from "@/components/rich-text";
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

const client = "Claude";

export async function generateMetadata({ params }: LocaleParams) {
  return guideMetadata("/assistants/claude", await resolveLocale(params), client);
}

// Keep in sync with "Connecting Claude" and the Claude callback policy in apps/app/MCP.md (MAR-200).
export default async function ClaudeGuidePage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("claude");
  const guides = await getTranslations("guides");
  const { strong, settings } = richTags;

  return (
    <GuidePage
      client={client}
      updated={t("updated")}
      requirements={[
        t.rich("requirements.where", {
          requirements: externalLink(
            "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp",
          ),
        }),
        t("requirements.noSecret"),
      ]}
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
          <li>{t.rich("steps.signIn", { strong })}</li>
          <li>{t.rich("steps.oauth", { strong })}</li>
          <li>{t.rich("steps.connect", { strong })}</li>
          <li>{t.rich("steps.use", { strong })}</li>
        </ol>
        <p>{t("after")}</p>
        <p>{t.rich("organizations", { strong })}</p>
      </section>

      <PermissionSection client={client} />

      <ExamplesSection />

      <GuideOutro
        disconnect={t.rich("disconnect", { strong, settings })}
        trouble={[
          t.rich("trouble.noOption", { strong }),
          t.rich("trouble.clientId", { strong }),
          t.rich("trouble.staleTools", { strong }),
          t.rich("trouble.noAnswer", { strong }),
        ]}
      />
    </GuidePage>
  );
}
