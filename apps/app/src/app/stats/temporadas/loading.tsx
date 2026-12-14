import { useTranslations } from "next-intl";
import { MobileShellSkeleton, PageHeaderShell, PlayerListSkeleton } from "@/components/layout/skeletons";

export default function Loading() {
  const t = useTranslations("seasons.history");
  return (
    <MobileShellSkeleton detail>
      <PageHeaderShell title={t("title")} />
      <PlayerListSkeleton />
    </MobileShellSkeleton>
  );
}
