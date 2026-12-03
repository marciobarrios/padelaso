"use client";

import { useTranslations } from "next-intl";
import type { TimeRange } from "@padelaso/domain/stats";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface TimeRangeFilterProps {
  value: TimeRange;
  onChange: (value: TimeRange) => void;
}

const OPTIONS: { value: TimeRange; days?: number }[] = [
  { value: "all" },
  { value: "90d", days: 90 },
  { value: "30d", days: 30 },
];

export function TimeRangeFilter({ value, onChange }: TimeRangeFilterProps) {
  const t = useTranslations("stats.timeRange");
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as TimeRange)}>
      <TabsList className="w-full" aria-label={t("label")}>
        {OPTIONS.map((opt) => (
          <TabsTrigger key={opt.value} value={opt.value}>
            {opt.days ? t("lastDays", { days: opt.days }) : t("all")}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
