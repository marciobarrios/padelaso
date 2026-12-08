import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { completeLocales } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import english from "@padelaso/i18n/messages/en.json";
import catalan from "@padelaso/i18n/messages/ca.json";
import { listGroupsOnlyMine } from "@padelaso/data/queries";
import { getServerAuth } from "@/lib/server-auth";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { PageHeader } from "@/components/layout/page-header";
import { resolveLocale } from "@/i18n/locale";
import { getAccountLocale } from "@/i18n/request-locale";
import { DeleteAccount } from "./delete-account";
import { Integrations } from "./integrations";
import { LanguageSetting } from "./language";

// Settings offer a language once its catalog is complete (MAR-324).
const languageChoices = completeLocales({ es: spanish, en: english, ca: catalan });

export default async function SettingsPage() {
  const { user } = await getServerAuth();
  if (!user) redirect("/login");
  const [t, groupsDeleted] = await Promise.all([
    getTranslations("settings"),
    createServerSupabaseClient().then((supabase) => listGroupsOnlyMine(supabase, user.id)),
  ]);
  return (
    <main className="min-h-dvh">
      <PageHeader title={t("title")} backHref="/" />
      <div className="max-w-lg mx-auto p-4 space-y-8">
        {languageChoices.length > 1 && <Language />}
        <Integrations />
        <DeleteAccount groupsDeleted={groupsDeleted} />
      </div>
    </main>
  );
}

async function Language() {
  const [account, headerList] = await Promise.all([getAccountLocale(), headers()]);
  // Automático follows the browser's languages, as for a signed-in request.
  const automatic = resolveLocale({ account: null, acceptLanguage: headerList.get("accept-language") });
  return <LanguageSetting choices={languageChoices} current={account ?? null} automatic={automatic} />;
}
