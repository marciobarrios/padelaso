import type { Locale } from "@padelaso/i18n";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { linkClass, richTags } from "@/components/rich-text";
import { pageMetadata } from "@/i18n/metadata";
import type { Pathname } from "@/i18n/routing";
import { BackLink, GuideLink } from "./from-app";

export const mcpUrl = "https://app.padelaso.com/api/mcp";
export const link = linkClass;
export const heading = "font-pixel text-2xl leading-tight tracking-tight";

/** Title, description, canonical and alternates for a client's guide (`/assistants/chatgpt`). */
export async function guideMetadata(pathname: Pathname, locale: Locale, client: string) {
  const t = await getTranslations({ locale, namespace: "guides" });
  return pageMetadata({
    pathname,
    locale,
    title: t("metaTitle", { client }),
    description: t("metaDescription", { client }),
  });
}

/** The back link and language switch above every assistants page. */
export function GuideTopBar() {
  const t = useTranslations("common");
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
      <BackLink className={`${link} inline-flex min-h-11 items-center text-base`}>{t("backHome")}</BackLink>
      <LanguageSwitch className="text-ink-soft" />
    </div>
  );
}

/** Header and "before you start" box shared by the client guides. */
export function GuideIntro({
  client,
  updated,
  requirements,
}: {
  client: string;
  updated: string;
  requirements: ReactNode[];
}) {
  const t = useTranslations("guides");
  const common = useTranslations("common");
  return (
    <>
      <header className="space-y-4">
        <p className="text-[13px] font-extrabold tracking-[0.08em] uppercase">{common("aiAssistants")}</p>
        <h1 className="font-pixel text-4xl leading-tight tracking-tight sm:text-5xl">{t("title", { client })}</h1>
        <p className="text-lg text-ink-soft">{t("lead", { client })}</p>
        <p className="text-sm text-ink-soft">{updated}</p>
      </header>

      <aside aria-labelledby="requisitos" className="space-y-2 rounded-sm border-2 border-orange bg-card p-5">
        <h2 id="requisitos" className="font-[850]">{t("before")}</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>{t("needAccount")}</li>
          {requirements.map((requirement, index) => (
            <li key={index}>{requirement}</li>
          ))}
        </ul>
      </aside>
    </>
  );
}

const exampleKeys = ["recent", "myStats", "ranking", "record", "events", "removeEvent", "fix"] as const;

/** Requests worth trying right after connecting. `prefix` is how the client calls Padelaso in a chat (e.g. "@Padelaso "). */
export function ExamplesSection({ prefix = "" }: { prefix?: string }) {
  const t = useTranslations("guides.examples");
  return (
    <section aria-labelledby="ejemplos" className="space-y-4">
      <h2 id="ejemplos" className={heading}>{t("heading")}</h2>
      <ul className="space-y-2">
        {exampleKeys.map((key) => (
          <li key={key} className="rounded-sm border border-line bg-card px-4 py-3">{prefix}{t(key)}</li>
        ))}
      </ul>
      <p className="text-sm text-ink-soft">
        {t.rich("note", {
          assistants: (chunks) => <GuideLink href="/assistants" className={link}>{chunks}</GuideLink>,
        })}
      </p>
    </section>
  );
}

/** The single scope Padelaso grants, which is the same for every client. */
export function PermissionSection({ client }: { client: string }) {
  const t = useTranslations("guides.permission");
  return (
    <section aria-labelledby="permiso" className="space-y-4">
      <h2 id="permiso" className={heading}>{t("heading")}</h2>
      <p>{t.rich("intro", { client, strong: richTags.strong })}</p>
      <ul className="list-disc space-y-2 pl-6">
        <li>{t("groups")}</li>
        <li>{t("read")}</li>
        <li>{t("write", { client })}</li>
        <li>{t("removeEvent", { client })}</li>
      </ul>
      <p>{t.rich("limits", { privacy: richTags.privacy })}</p>
    </section>
  );
}

/** "How to disconnect it" and "If something goes wrong", shared by the client guides. */
export function GuideOutro({ disconnect, trouble }: { disconnect: ReactNode; trouble: ReactNode[] }) {
  const t = useTranslations("guides");
  return (
    <>
      <section aria-labelledby="desconectar" className="space-y-4">
        <h2 id="desconectar" className={heading}>{t("howToDisconnect")}</h2>
        <p>{disconnect}</p>
      </section>

      <section aria-labelledby="problemas" className="space-y-4">
        <h2 id="problemas" className={heading}>{t("trouble")}</h2>
        <ul className="list-disc space-y-2 pl-6">
          {trouble.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
