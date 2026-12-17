"use client";

import Link from "next/link";
import { Ball } from "@/components/layout/ball";

import { useTranslations } from "next-intl";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { PageHeader } from "@/components/layout/page-header";
import { MatchWizard } from "@/components/match/match-wizard";
import { usePlayers } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";

export default function NewMatchPage() {
  const t = useTranslations("matches");
  const nav = useTranslations("nav");
  const { activeGroup } = useGroup();
  const { players, loaded } = usePlayers(activeGroup?.id);

  if (!loaded) return (
    <div className="min-h-dvh flex flex-col">
      <PageHeader title={t("newMatch")} back />
      <LoadingStatus />
    </div>
  );

  if (players.length < 4) {
    return (
      <div className="min-h-dvh flex flex-col">
        <PageHeader title={t("newMatch")} back />
        <div className="flex-1 flex items-center justify-center px-4">
          <div className="text-center space-y-2">
            <Ball />
            <p className="font-medium">
              {t("new.needPlayers")}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("new.addMore", { count: 4 - players.length })}
            </p>
            <Link href="/players" className="inline-block py-3 text-primary underline">{nav("players")}</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <PageHeader title={t("newMatch")} back />
      <MatchWizard players={players} groupId={activeGroup?.id} />
    </div>
  );
}
