"use client";

import { useTranslations } from "next-intl";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import type { Match } from "@padelaso/domain/types";
import { weekStreak } from "@padelaso/domain/week-streak";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Weeks in a row with a match, and the record: the group's on Inicio, a
 * player's on their page (MAR-777). Nothing before the first match; a broken
 * streak only invites to start another.
 */
export function WeekStreakCard({
  matches,
  timeZone = DEFAULT_GROUP_TIMEZONE,
  className,
}: {
  matches: Match[];
  timeZone?: string;
  className?: string;
}) {
  const t = useTranslations("matches.weekStreak");
  const { current, record } = weekStreak(matches, timeZone);
  if (record === 0) return null;
  return (
    <Card className={className}>
      <CardContent className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 p-4">
        <p className="font-bold">
          <span aria-hidden="true">{current ? "🔥" : "🎾"} </span>
          {current ? t("current", { count: current }) : t("restart")}
        </p>
        <p className="text-sm text-muted-foreground tabular-nums">{t("record", { count: record })}</p>
      </CardContent>
    </Card>
  );
}
