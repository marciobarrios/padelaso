import { redirect } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import type { Group } from "@padelaso/domain/types";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { completeLocales } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import english from "@padelaso/i18n/messages/en.json";
import catalan from "@padelaso/i18n/messages/ca.json";
import { isWrappedBannerDismissed, listGroupsOnlyMine, listWrappedOptOuts } from "@padelaso/data/queries";
import { latestWrappedYear, wrappedBannerYear } from "@padelaso/domain/wrapped-display";
import { getServerAuth } from "@/lib/server-auth";
import { groupTimeZone } from "@/lib/wrapped-data";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { BottomNav, SignOutButton } from "@/components/layout/mobile-shell";
import { Ball } from "@/components/layout/ball";
import { TabHeader } from "@/components/layout/page-header";
import { resolveLocale } from "@/i18n/locale";
import { getAccountLocale } from "@/i18n/request-locale";
import { AppearanceSetting } from "./appearance";
import { DeleteAccount } from "./delete-account";
import { Integrations } from "./integrations";
import { LanguageSetting } from "./language";
import { WrappedSettings } from "./wrapped-settings";

// Settings offer a language once its catalog is complete (MAR-324).
const languageChoices = completeLocales({ es: spanish, en: english, ca: catalan });

export default async function SettingsPage() {
  const { user, groups, activeGroupId } = await getServerAuth();
  if (!user) redirect("/login");
  const [t, groupsDeleted] = await Promise.all([
    getTranslations("settings"),
    createServerSupabaseClient().then((supabase) => listGroupsOnlyMine(supabase, user.id)),
  ]);
  return (
    <main className="min-h-dvh pb-28">
      <TabHeader title={t("title")} group={false} />
      {/* Each section's title sits above its box (data-box); the appearance toggle needs no box. */}
      <div className="max-w-lg mx-auto p-4 space-y-8 [&>section>h2]:px-1 [&_[data-box]]:rounded-[18px] [&_[data-box]]:border-[3px] [&_[data-box]]:border-line [&_[data-box]]:bg-card [&_[data-box]]:p-4 [&_[data-box]]:shadow-print">
        <Wrapped userId={user.id} group={groups.find((group) => group.id === activeGroupId) ?? groups[0]} />
        <AppearanceSetting />
        {languageChoices.length > 1 && <Language />}
        <Integrations />
        <SignOutButton />
        <DeleteAccount groupsDeleted={groupsDeleted} />
        <footer className="flex items-center justify-center py-4 font-heading text-xl"><span className="mr-2"><Ball size={28} /></span>Padelaso</footer>
      </div>
      {groups.length > 0 && <BottomNav />}
    </main>
  );
}

async function Language() {
  const [account, headerList] = await Promise.all([getAccountLocale(), headers()]);
  // Automático follows the browser's languages, as for a signed-in request.
  const automatic = resolveLocale({ account: null, acceptLanguage: headerList.get("accept-language") });
  return <LanguageSetting choices={languageChoices} current={account ?? null} automatic={automatic} />;
}

/** The active group's newest Wrapped (MAR-496); nothing before the first one opens. */
async function Wrapped({ userId, group }: { userId: string; group: Group | undefined }) {
  if (!group) return null;
  const now = new Date();
  const year = latestWrappedYear(now, groupTimeZone(group));
  if (year === null) return null;
  const supabase = await createServerSupabaseClient();
  let choices;
  try {
    choices = await Promise.all([
      isWrappedBannerDismissed(supabase, year),
      listWrappedOptOuts(supabase, group.id),
      supabase.from("players").select("id").eq("group_id", group.id).eq("user_id", userId).maybeSingle(),
    ]);
  } catch (error) {
    // The rest of Settings still works without it.
    Sentry.captureException(error, { tags: { operation: "wrapped-settings" } });
    return null;
  }
  const [bannerDismissed, optedOut, { data: me }] = choices;
  return (
    <WrappedSettings
      year={year}
      bannerDismissed={bannerDismissed}
      bannerSeason={wrappedBannerYear(now, groupTimeZone(group)) === year}
      naming={me ? { groupId: group.id, groupName: `${group.emoji} ${group.name}`, playerId: me.id as string, named: !optedOut.includes(me.id as string) } : null}
    />
  );
}
