import { MobileShell } from "@/components/layout/mobile-shell";
import { WrappedBannerSlot } from "@/components/wrapped/wrapped-banner";
import {
  requireActiveGroup,
  requireCompetition,
  requireGroupMembers,
  requireMatchEvents,
  requireMatchList,
  requireUpcomingMatches,
} from "@/lib/server-data";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { HOME_MATCHES } from "@/lib/utils";
import { wrappedBannerFor } from "@/lib/wrapped-data";
import { HomePageContent } from "./_components/home-page-content";

export default async function HomePage() {
  const { user, activeGroup } = await requireActiveGroup();
  const list = requireMatchList();
  const [{ data }, banner, upcoming, members, competition, events] = await Promise.all([
    list,
    wrappedBannerFor(user, activeGroup, list.then(({ data }) => data)),
    requireUpcomingMatches(),
    requireGroupMembers(),
    requireCompetition(),
    requireMatchEvents(),
  ]);
  // The browser reads the whole history again; the page only carries what its cards show.
  const shown = new Set(data.matches.slice(0, HOME_MATCHES).map((match) => match.id));

  return (
    <MobileShell>
      <GroupDataHydrator
        groupId={activeGroup.id}
        matches={data.matches}
        upcoming={upcoming}
        players={data.players}
        members={members}
        competition={competition}
        events={events?.filter((event) => shown.has(event.matchId))}
      >
        <HomePageContent wrappedBanner={<WrappedBannerSlot groupId={activeGroup.id} banner={banner} />} />
      </GroupDataHydrator>
    </MobileShell>
  );
}
