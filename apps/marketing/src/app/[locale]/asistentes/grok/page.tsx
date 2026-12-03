import { getTranslations, setRequestLocale } from "next-intl/server";
import { richTags } from "@/components/rich-text";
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

const client = "Grok Bot";

export async function generateMetadata({ params }: LocaleParams) {
  return guideMetadata("/asistentes/grok", await resolveLocale(params), client);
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
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink sm:px-8 sm:py-16">
      <GuideTopBar />
      <article className="mt-8 space-y-10 text-base leading-relaxed">
        <GuideIntro
          client={client}
          updated={t("updated")}
          requirements={[t("requirements.noSecret"), t.rich("requirements.cursor", { strong })]}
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
      </article>
    </main>
  );
}
