import { MobileShell } from "@/components/layout/mobile-shell";
import { requireGroupContext } from "@/lib/server-data";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { StatsPageContent } from "@/app/_components/stats-page-content";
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
