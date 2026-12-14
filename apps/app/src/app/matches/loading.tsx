import { getTranslations } from "next-intl/server";
import {
  MatchesListSkeleton,
  MobileShellSkeleton,
  PageHeaderShell,
} from "@/components/layout/skeletons";

export default async function Loading() {
  const t = await getTranslations("matches");
  return (
    <MobileShellSkeleton detail>
      <PageHeaderShell title={t("title")} />
      <MatchesListSkeleton />
    </MobileShellSkeleton>
  );
}
