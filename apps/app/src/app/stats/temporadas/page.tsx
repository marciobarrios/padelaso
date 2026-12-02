import { redirect } from "next/navigation";
import { MobileShell } from "@/components/layout/mobile-shell";
import { getServerAuth } from "@/lib/server-auth";
import { SeasonHistoryContent } from "./content";

/**
 * «Campeones y salón de la fama» (MAR-236 §4.8, MAR-242). It reads only
 * players and the season projections, client-side, so it skips the full
 * group prefetch other pages hydrate.
 */
export default async function SeasonHistoryPage() {
  const { user, groups } = await getServerAuth();
  if (!user) redirect("/login");
  if (groups.length === 0) redirect("/groups/onboarding");
  return (
    <MobileShell>
      <SeasonHistoryContent />
    </MobileShell>
  );
}
