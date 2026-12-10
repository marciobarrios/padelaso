import { MobileShell } from "@/components/layout/mobile-shell";
import { WrappedBannerSlot } from "@/components/wrapped/wrapped-banner";
import { requireGroupContext } from "@/lib/server-data";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { wrappedBannerFor } from "@/lib/wrapped-data";
import { HomePageContent } from "./_components/home-page-content";

export default async function HomePage() {
  const { user, activeGroup, data } = await requireGroupContext();
  const banner = await wrappedBannerFor(user, activeGroup, data);

  return (
    <MobileShell>
      <GroupDataHydrator
        groupId={activeGroup.id}
        matches={data.matches}
        players={data.players}
      >
        <HomePageContent wrappedBanner={<WrappedBannerSlot groupId={activeGroup.id} banner={banner} />} />
      </GroupDataHydrator>
    </MobileShell>
  );
}
