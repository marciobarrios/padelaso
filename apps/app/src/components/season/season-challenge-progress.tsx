"use client";

import { useTranslations } from "next-intl";
import type { SeasonChallenge } from "@padelaso/domain/season-challenge";
import { cn } from "@/lib/utils";

/**
 * The season's shared goal and how far the group is (MAR-778), on Inicio's
 * season card and the season's own. Nothing for a season without one.
 */
export function SeasonChallengeProgress({
  challenge,
  played,
  className,
}: {
  challenge: SeasonChallenge | undefined;
  /** The season's counted matches. */
  played: number;
  className?: string;
}) {
  const t = useTranslations("seasons.challenge");
  if (!challenge) return null;
  const { goal } = challenge;
  const met = played >= goal;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-bold">
          <span aria-hidden="true">{met ? "🎉" : "🎯"} </span>
          {met ? t("met") : t("title")}
        </p>
        <p className="text-sm text-muted-foreground tabular-nums">{t("progress", { played, goal })}</p>
      </div>
      {/* The line above says the same. */}
      <div aria-hidden="true" className="h-3.5 overflow-hidden rounded-full border-2 border-ink bg-muted">
        <div className="h-full bg-sun" style={{ width: `${Math.min(1, played / goal) * 100}%` }} />
      </div>
    </div>
  );
}
