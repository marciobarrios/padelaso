"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gift, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { saveWrappedBanner } from "@/app/wrapped/actions";
import { wrappedHref } from "@/app/wrapped/_components/wrapped-href";
import { useGroup } from "@/components/group/group-provider";
import type { WrappedBannerInfo } from "@/lib/wrapped-data";

/**
 * Home's place for the banner. It stays mounted whether or not the server
 * sent one, so switching to another group (a client-only change) asks the
 * server for that group's banner.
 */
export function WrappedBannerSlot({ groupId, banner }: { groupId: string; banner: WrappedBannerInfo | null }) {
  const { activeGroup } = useGroup();
  const router = useRouter();
  const otherGroup = !!activeGroup && activeGroup.id !== groupId;

  useEffect(() => {
    if (otherGroup) router.refresh();
  }, [otherGroup, router]);

  if (otherGroup || !banner) return null;
  return <WrappedBanner key={`${banner.groupId}:${banner.year}`} {...banner} />;
}

/**
 * «Tu Wrapped 2026 está listo» on Home (MAR-496), on its own pink ticket. The filled button opens that story; when it's the player's,
 * an outline button below opens the group's. «Cerrar para siempre» saves the
 * choice with the account; Settings shows the banner again.
 */
function WrappedBanner({ year, scope }: WrappedBannerInfo) {
  const t = useTranslations("wrapped.banner");
  const [state, save, pending] = useActionState(saveWrappedBanner, "idle");
  const [closed, setClosed] = useState(false);


  // Hidden as soon as it's closed; it comes back only if saving failed.
  if ((closed || pending || state === "saved") && state !== "failed") {
    return (
      <p role="status" className="mb-6 text-sm text-muted-foreground">
        {t("closed")}
      </p>
    );
  }

  const close = () => {
    setClosed(true);
    const formData = new FormData();
    formData.set("year", String(year));
    formData.set("dismissed", "1");
    startTransition(() => save(formData));
  };

  return (
    <section
      aria-labelledby="wrapped-banner-title"
      className="on-color mb-6 -rotate-1 rounded-[18px] border-[3px] border-ink bg-pink p-4 text-ink shadow-print"
    >
      <div className="flex items-start gap-2">
        <Gift className="size-12 shrink-0 -rotate-6 rounded-lg border-2 border-ink bg-sun p-2.5" />
        <div className="flex-1 space-y-1">
          <h2 id="wrapped-banner-title" className="text-xl font-black leading-tight">
            {t("title", { year })}
          </h2>
          <p className="text-sm font-semibold">{t("body")}</p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label={t("dismiss")}
          className="-mt-1 -mr-1 grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        <Link
          href={wrappedHref(scope)}
          prefetch={false}
          className={buttonVariants()}
        >
          {t("open")}
        </Link>
        {scope === "player" && (
          <Link
            href={wrappedHref("group")}
            prefetch={false}
            className={buttonVariants({ variant: "outline" })}
          >
            {t("openGroup")}
          </Link>
        )}
      </div>
      {state === "failed" && (
        <p role="alert" className="mt-2 text-sm font-semibold">
          {t("dismissFailed")}
        </p>
      )}
    </section>
  );
}
