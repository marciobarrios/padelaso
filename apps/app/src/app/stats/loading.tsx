import {
  MobileShellSkeleton,
  PageHeaderShell,
  StatsPageSkeleton,
} from "@/components/layout/skeletons";
import { useTranslations } from "next-intl";

export default function Loading() {
  const t = useTranslations("stats");
  return (
    <MobileShellSkeleton>
      <PageHeaderShell title={t("title")} />
      <StatsPageSkeleton />
    </MobileShellSkeleton>
  );
}
