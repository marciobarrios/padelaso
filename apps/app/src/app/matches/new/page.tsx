"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ScheduledMatch } from "@padelaso/domain/types";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { PageHeader } from "@/components/layout/page-header";
import { MatchWizard } from "@/components/match/match-wizard";
import { buttonVariants } from "@/components/ui/button";
import { usePlayers, useUpcomingMatches } from "@/lib/db-hooks";
import { useHasStarted } from "@/lib/viewer-clock";
import { useGroup } from "@/components/group/group-provider";

/** `?scheduled=<id>` records that scheduled match's result (MAR-797). */
export default function NewMatchPage({ searchParams }: { searchParams: Promise<{ scheduled?: string | string[] }> }) {
  const t = useTranslations("matches");
  const { scheduled: scheduledId } = use(searchParams);
  const { activeGroup } = useGroup();
  const { players, loaded } = usePlayers(activeGroup?.id);
  const { upcoming } = useUpcomingMatches(scheduledId ? activeGroup?.id : undefined);
  const found = upcoming?.find((match) => match.id === scheduledId);
  const hasStarted = useHasStarted(found?.startsAt);
  // Kept once found: saving takes the match off the list while the form is still open.
  const [kept, setKept] = useState<ScheduledMatch>();
  if (found && hasStarted && kept?.id !== found.id) setKept(found);
  const scheduled = kept?.id === scheduledId ? kept : undefined;

  let content;
  if (!loaded || (scheduledId && !scheduled && !upcoming)) {
    content = <LoadingStatus />;
  } else if (scheduledId && !scheduled) {
    content = (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-4 py-12 text-center">
        <p className="text-muted-foreground">{t("upcoming.noResultNeeded")}</p>
        <Link href="/" className={buttonVariants()}>{t("upcoming.backHome")}</Link>
      </div>
    );
  } else {
    content = (
      <MatchWizard
        key={scheduled?.id}
        players={players}
        groupId={activeGroup?.id}
        seasonsEnabled={activeGroup?.seasonsEnabled !== false}
        scheduled={scheduled}
      />
    );
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <PageHeader title={t(scheduledId ? "upcoming.recordResult" : "newMatch")} back />
      {content}
    </div>
  );
}
