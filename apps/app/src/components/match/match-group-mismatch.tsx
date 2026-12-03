"use client";

import { useTranslations } from "next-intl";
import { MobileShell } from "@/components/layout/mobile-shell";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useGroup } from "@/components/group/group-provider";

export function MatchGroupMismatch({
  groupId,
  title,
}: {
  groupId: string;
  title?: string;
}) {
  const t = useTranslations("matches");
  const { groups, setActiveGroupId } = useGroup();
  const matchGroup = groups.find((group) => group.id === groupId);

  return (
    <MobileShell>
      <PageHeader title={title ?? t("match")} back />
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-4 py-12 text-center">
        <p className="text-muted-foreground">
          {t("detail.otherGroup")}
        </p>
        {matchGroup && (
          <Button onClick={() => setActiveGroupId(matchGroup.id)}>
            {t("detail.switchGroup", { emoji: matchGroup.emoji, name: matchGroup.name })}
          </Button>
        )}
      </div>
    </MobileShell>
  );
}
