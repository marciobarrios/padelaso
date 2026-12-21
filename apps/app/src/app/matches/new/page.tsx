"use client";

import { useTranslations } from "next-intl";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { PageHeader } from "@/components/layout/page-header";
import { MatchWizard } from "@/components/match/match-wizard";
import { usePlayers } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";

export default function NewMatchPage() {
  const t = useTranslations("matches");
  const { activeGroup } = useGroup();
  const { players, loaded } = usePlayers(activeGroup?.id);

  if (!loaded) return (
    <div className="min-h-dvh flex flex-col">
      <PageHeader title={t("newMatch")} back />
      <LoadingStatus />
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col">
      <PageHeader title={t("newMatch")} back />
      <MatchWizard players={players} groupId={activeGroup?.id} seasonsEnabled={activeGroup?.seasonsEnabled !== false} />
    </div>
  );
}
