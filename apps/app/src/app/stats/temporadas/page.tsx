import { MobileShell } from "@/components/layout/mobile-shell";
import { requireGroupContext } from "@/lib/server-data";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { SeasonHistoryContent } from "./content";

/** «Campeones y salón de la fama» (MAR-236 §4.8, MAR-242). */
export default async function SeasonHistoryPage() {
  const { activeGroup, data } = await requireGroupContext();
  return (
    <MobileShell>
      <GroupDataHydrator
        groupId={activeGroup.id}
        matches={data.matches}
        players={data.players}
        events={data.events}
        votes={data.votes}
      >
        <SeasonHistoryContent />
      </GroupDataHydrator>
    </MobileShell>
  );
}
