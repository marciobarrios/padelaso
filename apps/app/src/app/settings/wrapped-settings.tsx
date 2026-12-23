"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { buttonVariants, Button } from "@/components/ui/button";
import { saveWrappedBanner, saveWrappedNaming } from "@/app/wrapped/actions";
import { wrappedHref } from "@/app/wrapped/_components/wrapped-href";
import { cn } from "@/lib/utils";

export interface WrappedSettingsProps {
  year: number;
  /** The user closed the banner on Home. */
  bannerDismissed: boolean;
  /** Home shows banners now (1 December to 31 January). */
  bannerSeason: boolean;
  /** The user's player in the active group, and whether it's named in the group's slides. */
  naming: { groupId: string; groupName: string; playerId: string; named: boolean } | null;
}

/**
 * The Wrapped in Settings (MAR-496): open it, show the Home banner again,
 * and choose whether the group's slides name you.
 */
export function WrappedSettings({ year, bannerDismissed, bannerSeason, naming }: WrappedSettingsProps) {
  const t = useTranslations("settings.wrapped");
  const links = useTranslations("wrapped.banner");
  const [bannerState, saveBanner, bannerPending] = useActionState(saveWrappedBanner, "idle");
  const [namingState, saveNaming, namingPending] = useActionState(saveWrappedNaming, "idle");

  return (
    <section aria-labelledby="wrapped-settings-title" className="space-y-3">
      <h2 id="wrapped-settings-title" className="px-1 text-2xl">
        {t("title", { year })}
      </h2>
      <div data-box className="space-y-4">
      <div className="flex flex-col gap-2">
        {naming && (
          <Link href={wrappedHref("player")} prefetch={false} className={cn(buttonVariants(), "min-h-11 w-full")}>
            {links("open")}
          </Link>
        )}
        <Link href={wrappedHref("group")} prefetch={false} className={cn(buttonVariants({ variant: naming ? "outline" : "default" }), "min-h-11 w-full")}>
          {links("openGroup")}
        </Link>
      </div>

      {bannerDismissed && bannerSeason && (
        <form action={saveBanner} className="space-y-2">
          <p className="text-sm text-muted-foreground">{t("bannerHidden")}</p>
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="dismissed" value="0" />
          <Button type="submit" variant="outline" className="min-h-11 w-full" disabled={bannerPending}>
            {bannerPending ? t("saving") : t("showBanner")}
          </Button>
        </form>
      )}
      <p role="status" className="text-sm">
        {bannerState === "saved" && !bannerDismissed ? t("bannerShown") : ""}
      </p>
      {bannerState === "failed" && <p role="alert" className="text-sm">{t("saveFailed")}</p>}

      {naming && (
        <form action={saveNaming} className="space-y-2">
          <input type="hidden" name="groupId" value={naming.groupId} />
          <input type="hidden" name="playerId" value={naming.playerId} />
          <input type="hidden" name="named" value={naming.named ? "0" : "1"} />
          <p id="wrapped-naming-hint" className="text-sm text-muted-foreground">
            {naming.named ? t("namedHint", { group: naming.groupName }) : t("unnamedHint", { group: naming.groupName })}
          </p>
          <Button
            type="submit"
            variant="outline"
            className="min-h-11 w-full"
            aria-describedby="wrapped-naming-hint"
            disabled={namingPending}
          >
            {namingPending ? t("saving") : naming.named ? t("optOut") : t("optIn")}
          </Button>
          {namingState === "failed" && <p role="alert" className="text-sm">{t("saveFailed")}</p>}
        </form>
      )}
      </div>
    </section>
  );
}
