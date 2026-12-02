import { MobileShellSkeleton, PageHeaderShell, PlayerListSkeleton } from "@/components/layout/skeletons";

export default function Loading() {
  return (
    <MobileShellSkeleton>
      <PageHeaderShell title="Campeones" />
      <PlayerListSkeleton />
    </MobileShellSkeleton>
  );
}
