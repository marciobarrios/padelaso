import { getTranslations } from "next-intl/server";
import {
  MobileShellSkeleton,
  PageHeaderShell,
  PlayerListSkeleton,
} from "@/components/layout/skeletons";

export default async function Loading() {
  const t = await getTranslations("players");
  return (
    <MobileShellSkeleton>
      <PageHeaderShell title={t("title")} />
      <div className="max-w-lg mx-auto">
        <PlayerListSkeleton />
      </div>
    </MobileShellSkeleton>
  );
}
