"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { closeAdminHandoverNotice } from "../actions";

/**
 * Tells someone the group is now theirs to run because its only admin deleted
 * their account (MAR-423). Shown until closed, which is saved with the account.
 */
export function AdminHandoverBanner({ groupId }: { groupId: string }) {
  const t = useTranslations("groups");
  const common = useTranslations("common");
  const [closed, setClosed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();

  if (closed) return null;

  // Hidden at once; it comes back only if saving failed.
  const close = () => {
    setClosed(true);
    startTransition(async () => {
      const saved = await closeAdminHandoverNotice(groupId).catch(() => false);
      if (saved) return;
      setFailed(true);
      setClosed(false);
    });
  };

  return (
    <Card className="mb-6">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-2">
          <div className="flex-1 space-y-1">
            <h2 className="font-heading text-[22px] font-extrabold">{t("adminHandover.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("adminHandover.body")}</p>
          </div>
          <Button variant="ghost" size="icon" className="-mt-1 -mr-1 size-11 shrink-0" aria-label={t("adminHandover.dismiss")} onClick={close}>
            <X aria-hidden="true" />
          </Button>
        </div>
        <Link href={`/groups/${groupId}`} prefetch={false} className={buttonVariants({ variant: "outline" })}>
          {t("settings")}
        </Link>
        {failed && <p role="alert" className="text-sm font-semibold">{common("saveFailed")}</p>}
      </CardContent>
    </Card>
  );
}
