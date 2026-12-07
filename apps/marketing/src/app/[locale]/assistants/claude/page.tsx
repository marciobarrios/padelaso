import { getTranslations, setRequestLocale } from "next-intl/server";
import { externalLink, richTags } from "@/components/rich-text";
import { type LocaleParams, resolveLocale } from "@/i18n/metadata";
import { CopyUrl } from "../copy-url";
import {
  ExamplesSection,
  GuideIntro,
  GuideOutro,
  GuideTopBar,
  guideMetadata,
  heading,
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
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink sm:px-8 sm:py-16">
      <GuideTopBar />
      <article className="mt-8 space-y-10 text-base leading-relaxed">
        <GuideIntro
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
        />

        <section aria-labelledby="pasos" className="space-y-5">
          <h2 id="pasos" className={heading}>{guides("howToConnect")}</h2>
          <p>{t("buttonsNote")}</p>
          <ol className="list-decimal space-y-5 pl-6 marker:font-[850]">
            <li>{t.rich("steps.open", { strong })}</li>
            <li className="space-y-3">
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
      </article>
    </main>
  );
}
