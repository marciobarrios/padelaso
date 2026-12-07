import { getTranslations, setRequestLocale } from "next-intl/server";
import { richTags } from "@/components/rich-text";
import { type LocaleParams, pageMetadata, resolveLocale } from "@/i18n/metadata";
import { GuideLink } from "./from-app";
import { GuideTopBar, heading, link } from "./guide-parts";

export async function generateMetadata({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "assistants" });
  return pageMetadata({
    pathname: "/assistants",
    locale,
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

/**
 * One entry per supported assistant. What follows on this page is the same in
 * every client; only connecting, approval prompts and refreshing tools differ,
 * and those live in each client's own guide.
 */
const clients = [
  { key: "chatgpt", name: "ChatGPT", href: "/assistants/chatgpt" },
  { key: "claude", name: "Claude", href: "/assistants/claude" },
  { key: "grok", name: "Grok Bot", href: "/assistants/grok" },
] as const;

const exampleKeys = ["record", "recent", "playerStats", "ranking", "season", "elo", "events", "fix"] as const;

// Keep in sync with validateMatchDraft (packages/domain/src/matches.ts), the
// create_match and update_match tool schemas, and public.create_match.
const ruleKeys = ["teams", "sets", "date", "optional", "duplicates"] as const;

export default async function AssistantsHelpPage({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("assistants");
  const common = await getTranslations("common");
  const { strong, app, settings, privacy } = richTags;

  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink sm:px-8 sm:py-16">
      <GuideTopBar />
      <article className="mt-8 space-y-10 text-base leading-relaxed">
        <header className="space-y-4">
          <p className="text-[13px] font-extrabold tracking-[0.08em] uppercase">{common("aiAssistants")}</p>
          <h1 className="font-pixel text-4xl leading-tight tracking-tight sm:text-5xl">{t("title")}</h1>
          <p className="text-lg text-ink-soft">{t("lead")}</p>
          <p className="text-sm text-ink-soft">{t("updated")}</p>
        </header>

        <section aria-labelledby="conectar" className="space-y-4">
          <h2 id="conectar" className={heading}>{t("connect.heading")}</h2>
          <p>{t("connect.intro")}</p>
          <ul className="space-y-3">
            {clients.map((client) => (
              <li key={client.key} className="rounded-sm border-2 border-orange bg-card p-5">
                <GuideLink href={client.href} className={`${link} font-[850] text-lg`}>
                  {t("connect.link", { client: client.name })}
                </GuideLink>
                <p className="mt-1 text-ink-soft">{t(`connect.${client.key}`)}</p>
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-soft">{t("connect.more")}</p>
        </section>

        <section aria-labelledby="ejemplos" className="space-y-4">
          <h2 id="ejemplos" className={heading}>{t("examples.heading")}</h2>
          <ul className="space-y-2">
            {exampleKeys.map((key) => (
              <li key={key} className="rounded-sm border border-line bg-card px-4 py-3">{t(`examples.${key}`)}</li>
            ))}
          </ul>
          <p className="text-sm text-ink-soft">{t("examples.note")}</p>
        </section>

        <section aria-labelledby="registrar" className="space-y-4">
          <h2 id="registrar" className={heading}>{t("record.heading")}</h2>
          <ol className="list-decimal space-y-3 pl-6 marker:font-[850]">
            <li>{t("record.find")}</li>
            <li>{t("record.confirm")}</li>
            <li>{t("record.link")}</li>
          </ol>
        </section>

        <section aria-labelledby="reglas" className="space-y-4">
          <h2 id="reglas" className={heading}>{t("rules.heading")}</h2>
          <ul className="list-disc space-y-2 pl-6">
            {ruleKeys.map((key) => <li key={key}>{t(`rules.${key}`)}</li>)}
          </ul>
        </section>

        <section aria-labelledby="corregir" className="space-y-4">
          <h2 id="corregir" className={heading}>{t("fix.heading")}</h2>
          <p>{t("fix.intro")}</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>{t("fix.events")}</li>
            <li>{t("fix.removeEvent")}</li>
            <li>{t("fix.details")}</li>
          </ul>
          <p>{t.rich("fix.limits", { app })}</p>
        </section>

        <section aria-labelledby="problemas" className="space-y-4">
          <h2 id="problemas" className={heading}>{t("trouble.heading")}</h2>
          <p>{t("trouble.staleTools")}</p>
          <p>{t.rich("trouble.disconnect", { strong, settings, privacy })}</p>
        </section>
      </article>
    </main>
  );
}
