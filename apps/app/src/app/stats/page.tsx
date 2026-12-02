import Link from "next/link";
import { MobileShell } from "@/components/layout/mobile-shell";
import { PageHeader } from "@/components/layout/page-header";
import { requireGroupContext } from "@/lib/server-data";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { StatsPageContent } from "@/app/_components/stats-page-content";
import { parseSeasonParam } from "@padelaso/domain/season-recap";

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ grupo?: string | string[]; temporada?: string | string[] }>;
}) {
  const [{ activeGroup, data }, params] = await Promise.all([requireGroupContext(), searchParams]);
  const link = { groupId: single(params.grupo), season: parseSeasonParam(single(params.temporada)) };

  if (data.matches.length === 0) {
    return (
      <MobileShell>
        <PageHeader title="Stats" />
        <div className="flex-1 flex items-center justify-center px-4">
          <div className="text-center space-y-2 -mt-20">
            <p className="text-4xl">📊</p>
            <p className="text-muted-foreground">
              Juega partidos para ver estadísticas
            </p>
            {activeGroup.seasonsEnabled !== false && (
              <Link
                href="/matches/new"
                className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
              >
                Registra un partido para empezar la temporada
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
