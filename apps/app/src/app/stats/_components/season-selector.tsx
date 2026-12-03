"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { seasonPickerSteps, type GroupSeason, type SeasonOption } from "@padelaso/domain/season-lifecycle";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { seasonName, seasonPickerLabel, seasonStatusLabel } from "@padelaso/domain/season-copy";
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

/**
 * Season picker (MAR-236 §4.1): arrows step through selectable seasons and the
 * bottom sheet lists every quarter newest first. `options` is newest first.
 */
export function SeasonSelector({
  options,
  selectedId,
  onSelect,
}: {
  options: SeasonOption[];
  selectedId: string;
  onSelect: (seasonId: string) => void;
}) {
  const t = useTranslations();
  const m = useMessage();
  const { selected, older, newer } = seasonPickerSteps(options, selectedId);
  if (!selected) return null;

  const arrow =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="flex items-center gap-1 rounded-full bg-muted/60 px-1">
      <button
        type="button"
        className={arrow}
        aria-label={t("seasons.picker.older")}
        disabled={!older}
        onClick={() => older && onSelect(older.id)}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      <Drawer>
        <DrawerTrigger asChild>
          <button
            type="button"
            className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label={m(seasonPickerLabel(selected))}
          >
            <span className="truncate">
              {m(seasonName(selected))} · {m(seasonStatusLabel(selected.status))}
            </span>
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          </button>
        </DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>{t("seasons.picker.history")}</DrawerTitle>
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
                        "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium",
                        season.id === selectedId ? "bg-primary/10 text-primary" : "hover:bg-muted",
                      )}
                      onClick={() => onSelect(season.id)}
                    >
                      {m(seasonName(season))}
                      <SeasonStatusChip season={season} />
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
          </ul>
          <div className="border-t border-border p-4">
            <DrawerClose asChild>
              <HallOfFameLink />
            </DrawerClose>
          </div>
        </DrawerContent>
      </Drawer>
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
