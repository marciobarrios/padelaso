"use client";

import { Ball } from "@/components/layout/ball";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useGroup } from "@/components/group/group-provider";
import { InviteActions } from "@/components/group/invite-actions";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The step right after creating a group: invite friends, or skip to Home. */
export function InviteStepContent({ groupId }: { groupId: string }) {
  const t = useTranslations("groups.invite");
  const router = useRouter();
  const { groups, loading } = useGroup();
  const group = groups.find((g) => g.id === groupId);

  useEffect(() => {
    if (!loading && !group) router.replace("/");
  }, [loading, group, router]);

  if (!group) return <LoadingFallback />;

  return (
    <div className="court-cover min-h-dvh flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto mb-8 w-fit -rotate-6 rounded-[26px] border-[3px] border-ink bg-sun p-4 text-ink shadow-print"><Ball mono size={76} /></div>
          <h1 className="text-2xl font-bold font-heading">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
        </div>
        <InviteActions group={group} />
        <Link
          href="/"
          replace
          className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "w-full text-white underline hover:bg-white/15 hover:text-white")}
        >
          {t("notNow")}
        </Link>
      </div>
    </div>
  );
}
