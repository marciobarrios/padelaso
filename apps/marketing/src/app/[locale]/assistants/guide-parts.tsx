import type { Locale } from "@padelaso/i18n";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { richTags } from "@/components/rich-text";
import { pageMetadata } from "@/i18n/metadata";
import type { Pathname } from "@/i18n/routing";
import { DocPage } from "../_landing/doc-page";
import { GuideLink } from "./from-app";

export const mcpUrl = "https://app.padelaso.com/api/mcp";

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

/** A client's guide: its header, the "before you start" box, then the page's sections. */
export function GuidePage({
  client,
  updated,
  requirements,
  children,
}: {
  client: string;
  updated: string;
  requirements: ReactNode[];
  children: ReactNode;
}) {
  const t = useTranslations("guides");
  const common = useTranslations("common");
  return (
    <DocPage
      current="assistants"
      kicker={common("aiAssistants")}
      title={t("title", { client })}
      lead={t("lead", { client })}
      updated={updated}
    >
      <aside aria-labelledby="requisitos" className="l-callout">
        <h2 id="requisitos">{t("before")}</h2>
        <ul>
          <li>{t("needAccount")}</li>
          {requirements.map((requirement, index) => (
            <li key={index}>{requirement}</li>
          ))}
        </ul>
      </aside>
      {children}
    </DocPage>
  );
}

const exampleKeys = ["recent", "myStats", "ranking", "record", "events", "removeEvent", "fix"] as const;

/** Requests worth trying right after connecting. `prefix` is how the client calls Padelaso in a chat (e.g. "@Padelaso "). */
export function ExamplesSection({ prefix = "" }: { prefix?: string }) {
  const t = useTranslations("guides.examples");
  return (
    <section aria-labelledby="ejemplos">
      <h2 id="ejemplos">{t("heading")}</h2>
      <ul className="l-prompts">
        {exampleKeys.map((key) => (
          <li key={key}>{prefix}{t(key)}</li>
        ))}
      </ul>
      <p className="l-note">
        {t.rich("note", {
          assistants: (chunks) => <GuideLink href="/assistants">{chunks}</GuideLink>,
        })}
      </p>
    </section>
  );
}

/** The single scope Padelaso grants, which is the same for every client. */
export function PermissionSection({ client }: { client: string }) {
  const t = useTranslations("guides.permission");
  return (
    <section aria-labelledby="permiso">
      <h2 id="permiso">{t("heading")}</h2>
      <p>{t.rich("intro", { client, strong: richTags.strong })}</p>
      <ul>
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
      <section aria-labelledby="desconectar">
        <h2 id="desconectar">{t("howToDisconnect")}</h2>
        <p>{disconnect}</p>
      </section>

      <section aria-labelledby="problemas">
        <h2 id="problemas">{t("trouble")}</h2>
        <ul>
          {trouble.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
