"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { SeasonNotice as Notice } from "@/lib/season-notices";

/** A one-time card on the Temporada tab (MAR-236 §4.5, §4.6); see useSeasonNotice. */
export function SeasonNotice({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  const t = useTranslations("seasons.notices");
  return (
    <div role="note" className="flex items-start gap-2 rounded-2xl border border-primary/40 bg-primary/[0.06] p-3 text-sm">
      <div className="min-w-0 flex-1">
        <p>{t(notice)}</p>
        {notice === "retroactive" && (
          <Link
            href="/stats/temporadas"
            prefetch={false}
            className="mt-1 inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("viewHistory")}
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t("dismiss")}
        className="-my-2.5 -mr-2.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
