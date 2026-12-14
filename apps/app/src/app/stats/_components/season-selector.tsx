"use client";

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { seasonPickerSteps, type GroupSeason, type SeasonOption } from "@padelaso/domain/season-lifecycle";
import { Drawer, DrawerClose, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { seasonName, seasonStatusLabel } from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";
import { HallOfFameLink } from "./season-awards";

export function SeasonStatusChip({ season }: { season: GroupSeason }) {
  const t = useTranslations();
  const m = useMessage();
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-xs font-medium",
          season.status === "active" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
        )}
      >
        {m(seasonStatusLabel(season.status))}
      </span>
      {season.backfilledAt && (
        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {t("seasons.picker.retroactive")}
        </span>
      )}
    </span>
  );
}

/** Step through selectable quarters without reopening the period drawer. */
export function SeasonSteps({
  options,
  selectedId,
  onSelect,
}: {
  options: SeasonOption[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const { selected, older, newer } = seasonPickerSteps(options, selectedId);
  const t = useTranslations();
  if (!selected || (!older && !newer)) return null;
  const arrow =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={arrow}
        aria-label={t("seasons.picker.older")}
        disabled={!older}
        onClick={() => older && onSelect(older.id)}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={arrow}
        aria-label={t("seasons.picker.newer")}
        disabled={!newer}
        onClick={() => newer && onSelect(newer.id)}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function PeriodSelector({
  options,
  selectedId,
  onSelect,
}: {
  options: SeasonOption[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations();
  const m = useMessage();
  const { selected } = seasonPickerSteps(options, selectedId);
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <button
          type="button"
          className="flex min-h-11 max-w-full flex-auto items-center justify-center gap-2 rounded-full border-[3px] border-ink bg-sun px-3 text-sm font-extrabold text-ink shadow-print"
        >
          <CalendarDays className="size-4 shrink-0" />
          <span className="truncate">{selected ? m(seasonName(selected)) : t("stats.period.all")}</span>
          <ChevronDown className="size-4 shrink-0" />
        </button>
      </DrawerTrigger>
      <DrawerContent aria-describedby={undefined}>
        <DrawerHeader>
          <DrawerTitle>{t("stats.period.title")}</DrawerTitle>
        </DrawerHeader>
        <ul className="space-y-1 overflow-y-auto p-4">
          {options.map(({ season, selectable: canSelect }) => (
            <li key={season.id}>
              {canSelect ? (
                <DrawerClose asChild>
                  <button
                    type="button"
                    aria-current={season.id === selectedId ? "true" : undefined}
                    className={cn(
                      "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border-2 px-3 py-2 text-left text-sm font-bold",
                      season.id === selectedId ? "bg-sun text-ink border-ink" : "bg-card",
                    )}
                    onClick={() => onSelect(season.id)}
                  >
                    {m(seasonName(season))}
                    <span className="rounded-full bg-card text-foreground">
                      <SeasonStatusChip season={season} />
                    </span>
                  </button>
                </DrawerClose>
              ) : (
                <div className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm text-muted-foreground">
                  {m(seasonName(season))}
                  <span className="text-xs">{t("seasons.picker.noMatches")}</span>
                </div>
              )}
            </li>
          ))}
          <li>
            <DrawerClose asChild>
              <button
                type="button"
                aria-current={!selected ? "true" : undefined}
                onClick={() => onSelect("all")}
                className="min-h-12 w-full rounded-xl border-2 px-3 text-left text-sm font-bold aria-current:border-ink aria-current:bg-sun aria-current:text-ink"
              >
                {t("stats.period.all")}
              </button>
            </DrawerClose>
          </li>
        </ul>
        <div className="border-t border-border p-4">
          <DrawerClose asChild>
            <HallOfFameLink />
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
