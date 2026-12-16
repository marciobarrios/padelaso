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

const client = "ChatGPT";

export async function generateMetadata({ params }: LocaleParams) {
  return guideMetadata("/assistants/chatgpt", await resolveLocale(params), client);
}

export default async function ChatGptGuidePage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("chatgpt");
  const guides = await getTranslations("guides");
  const { strong, settings } = richTags;

  return (
    <GuidePage
      client={client}
      updated={t("updated")}
      requirements={[
        t.rich("requirements.where", {
          requirements: externalLink(
            "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt",
          ),
        }),
        t("requirements.noSecret"),
      ]}
    >
      <section aria-labelledby="pasos">
        <h2 id="pasos">{guides("howToConnect")}</h2>
        <p>{t("buttonsNote")}</p>
        <ol className="l-steps-list">
          <li>{t.rich("steps.open", { strong, plugins: externalLink("https://chatgpt.com/plugins") })}</li>
          <li>
            <p>{t.rich("steps.url", { strong })}</p>
            <CopyUrl url={mcpUrl} />
          </li>
          <li>{t.rich("steps.oauth", { strong })}</li>
          <li>{t.rich("steps.risk", { strong })}</li>
          <li>{t.rich("steps.connect", { strong })}</li>
          <li>{t.rich("steps.use", { strong })}</li>
        </ol>
        <p>{t("after")}</p>
      </section>

      <PermissionSection client={client} />

      <ExamplesSection prefix="@Padelaso " />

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
