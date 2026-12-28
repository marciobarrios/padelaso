import { MobileShell } from "@/components/layout/mobile-shell";
import { requireActiveGroup } from "@/lib/server-data";
import { SeasonHistoryContent } from "./content";

/**
 * «Campeones y salón de la fama» (MAR-236 §4.8, MAR-242). It reads only
 * players and the season projections, client-side, so it skips the full
 * group prefetch other pages hydrate.
 */
export default async function SeasonHistoryPage() {
  await requireActiveGroup();
  return (
    <MobileShell>
      <SeasonHistoryContent />
    </MobileShell>
  );
}
