import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import { MobileShell } from "@/components/layout/mobile-shell";
import { PageHeader } from "@/components/layout/page-header";
import { requireGroupContext } from "@/lib/server-data";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { SeasonLinkNotice, StatsPageContent } from "@/app/_components/stats-page-content";
import { parseSeasonParam, seasonLinkPath } from "@padelaso/domain/season-recap";

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ grupo?: string | string[]; temporada?: string | string[] }>;
}) {
  const params = await searchParams;
  const link = { groupId: single(params.grupo), season: parseSeasonParam(single(params.temporada)) };
  // A signed-out member of a shared link comes back to it after signing in.
  const { activeGroup, data } = await requireGroupContext(
    link.groupId && link.season ? seasonLinkPath(link.groupId, link.season) : undefined,
  );

  const t = await getTranslations("stats");
  const linkElsewhere = link.groupId !== null && link.groupId !== activeGroup.id;
  if (data.matches.length === 0) {
    return (
      <MobileShell>
        <PageHeader title={t("title")} />
        <div className="flex-1 flex flex-col items-center justify-center gap-6 px-4">
          {linkElsewhere && (
            <div className="w-full max-w-lg">
              <SeasonLinkNotice groupId={link.groupId} />
            </div>
          )}
          <div className={cn("text-center space-y-2", !linkElsewhere && "-mt-20")}>
            <p className="text-4xl">📊</p>
            <p className="text-muted-foreground">
              {t("empty.title")}
            </p>
            {activeGroup.seasonsEnabled !== false && (
              <Link
                href="/matches/new"
                className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
              >
                {t("empty.recordMatch")}
              </Link>
            )}
          </div>
        </div>
      </MobileShell>
    );
  }

  return (
    <MobileShell>
      <GroupDataHydrator
        groupId={activeGroup.id}
        matches={data.matches}
        players={data.players}
        events={data.events}
        votes={data.votes}
      >
        <StatsPageContent link={link} />
      </GroupDataHydrator>
    </MobileShell>
  );
}
