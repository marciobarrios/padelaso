import type { CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { richTags } from "@/components/rich-text";
import { type LocaleParams, pageMetadata, resolveLocale } from "@/i18n/metadata";
import { DocPage } from "../_landing/doc-page";
import { GuideLink } from "./from-app";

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
  { key: "chatgpt", name: "ChatGPT", href: "/assistants/chatgpt", color: "var(--sky)" },
  { key: "claude", name: "Claude", href: "/assistants/claude", color: "var(--coral)" },
  { key: "grok", name: "Grok Bot", href: "/assistants/grok", color: "var(--lilac)" },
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
    <DocPage current="assistants" kicker={common("aiAssistants")} title={t("title")} lead={t("lead")} updated={t("updated")}>
      <section aria-labelledby="conectar">
        <h2 id="conectar">{t("connect.heading")}</h2>
        <p>{t("connect.intro")}</p>
        <ul className="l-clients">
          {clients.map((client) => (
            <li key={client.key} style={{ "--c": client.color } as CSSProperties}>
              <GuideLink href={client.href}>
                {t("connect.link", { client: client.name })}
                <ArrowRight aria-hidden="true" size={20} strokeWidth={2.75} />
              </GuideLink>
              <p>{t(`connect.${client.key}`)}</p>
            </li>
          ))}
        </ul>
        <p className="l-note">{t("connect.more")}</p>
      </section>

      <section aria-labelledby="ejemplos">
        <h2 id="ejemplos">{t("examples.heading")}</h2>
        <ul className="l-prompts">
          {exampleKeys.map((key) => (
            <li key={key}>{t(`examples.${key}`)}</li>
          ))}
        </ul>
        <p className="l-note">{t("examples.note")}</p>
      </section>

      <section aria-labelledby="registrar">
        <h2 id="registrar">{t("record.heading")}</h2>
        <ol className="l-steps-list">
          <li>{t("record.find")}</li>
          <li>{t("record.confirm")}</li>
          <li>{t("record.link")}</li>
        </ol>
      </section>

      <section aria-labelledby="reglas">
        <h2 id="reglas">{t("rules.heading")}</h2>
        <ul>
          {ruleKeys.map((key) => (
            <li key={key}>{t(`rules.${key}`)}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="corregir">
        <h2 id="corregir">{t("fix.heading")}</h2>
        <p>{t("fix.intro")}</p>
        <ul>
          <li>{t("fix.events")}</li>
          <li>{t("fix.removeEvent")}</li>
          <li>{t("fix.details")}</li>
        </ul>
        <p>{t.rich("fix.limits", { app })}</p>
      </section>

      <section aria-labelledby="problemas">
        <h2 id="problemas">{t("trouble.heading")}</h2>
        <p>{t("trouble.staleTools")}</p>
        <p>{t.rich("trouble.disconnect", { strong, settings, privacy })}</p>
      </section>
    </DocPage>
  );
}
