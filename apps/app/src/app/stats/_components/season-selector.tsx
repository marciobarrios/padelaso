"use client";

import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { GroupSeason, SeasonOption } from "@padelaso/domain/season-lifecycle";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { SEASON_STATUS_LABEL, seasonName } from "@padelaso/domain/season-copy";
import { cn } from "@/lib/utils";


export function SeasonStatusChip({ season }: { season: GroupSeason }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-xs font-medium",
          season.status === "active" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
        )}
      >
        {SEASON_STATUS_LABEL[season.status]}
      </span>
      {season.backfilledAt && (
        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
          Retroactiva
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
  const selectable = options.filter((option) => option.selectable);
  const index = selectable.findIndex((option) => option.season.id === selectedId);
  const selected = selectable[index]?.season;
  const older = selectable[index + 1]?.season;
  const newer = index > 0 ? selectable[index - 1].season : undefined;
  if (!selected) return null;

  const arrow =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="flex items-center gap-1 rounded-full bg-muted/60 px-1">
      <button
        type="button"
        className={arrow}
        aria-label="Temporada anterior"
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
            aria-label={`${seasonName(selected)}, ${SEASON_STATUS_LABEL[selected.status]}. Cambiar temporada`}
          >
            <span className="truncate">
              {seasonName(selected)} · {SEASON_STATUS_LABEL[selected.status]}
            </span>
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          </button>
        </DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Historial de temporadas</DrawerTitle>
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
                      {seasonName(season)}
                      <SeasonStatusChip season={season} />
                    </button>
                  </DrawerClose>
                ) : (
                  <div className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm text-muted-foreground">
                    {seasonName(season)}
                    <span className="text-xs">Sin partidos</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="border-t border-border p-4">
            <DrawerClose asChild>
              <Link
                href="/stats/temporadas"
                className="flex min-h-11 items-center justify-center text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                Campeones y salón de la fama
              </Link>
            </DrawerClose>
          </div>
        </DrawerContent>
      </Drawer>
      <button
        type="button"
        className={arrow}
        aria-label="Temporada siguiente"
        disabled={!newer}
        onClick={() => newer && onSelect(newer.id)}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
