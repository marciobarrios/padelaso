"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import type { MatchEventType, PlayerId } from "@padelaso/domain/types";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { useMessage } from "@/i18n/message";
import { EventButton } from "./event-button";
import { eventTile } from "./event-tile";
import { PlayerChoices, type PlayerGroup } from "./player-choices";

/**
 * «+ Añadir» on the match: pick what happened, then who, in one bottom sheet.
 * Tapping a player adds the event and closes the sheet.
 */
export function AddEventSheet({
  open,
  onOpenChange,
  counts,
  groups,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  counts: ReadonlyMap<MatchEventType, number>;
  groups: PlayerGroup[];
  onAdd: (type: MatchEventType, playerId: PlayerId) => Promise<void>;
}) {
  const t = useTranslations("matches");
  const m = useMessage();
  const [type, setType] = useState<MatchEventType | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const config = type ? getEventConfig(type) : null;

  function change(next: boolean) {
    if (!next) {
      setType(null);
      setFailed(false);
    }
    onOpenChange(next);
  }

  async function add(playerId: PlayerId) {
    if (!type || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAdd(type, playerId);
      change(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={change}>
      <DrawerContent>
        <DrawerHeader className="pb-3">
          <DrawerTitle className="text-center text-2xl">{config ? t("who") : t("addEvent.title")}</DrawerTitle>
          <DrawerDescription className="text-center">{config ? t("addEvent.hint") : t("addEvent.what")}</DrawerDescription>
        </DrawerHeader>
        <div className="overflow-y-auto px-3 pb-2 pt-2">
          {!config ? (
            <div className="grid grid-cols-3 gap-2">
              {EVENT_CONFIGS.map((event) => (
                <EventButton
                  key={event.type}
                  config={event}
                  count={counts.get(event.type) ?? 0}
                  onPress={() => setType(event.type)}
                />
              ))}
            </div>
          ) : (
            <div className={cn("space-y-3", busy && "pointer-events-none opacity-60")} aria-busy={busy}>
              <div className="flex items-center gap-3 rounded-[14px] border-[2.5px] border-dashed border-muted-foreground px-3 py-2">
                <span aria-hidden="true" className={cn("grid size-[38px] shrink-0 place-items-center rounded-[11px] text-xl", eventTile(config.type))}>
                  {config.emoji}
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{m(config.label)}</span>
                <button
                  type="button"
                  onClick={() => {
                    setType(null);
                    setFailed(false);
                  }}
                  className="uppercase -mr-1 min-h-11 rounded-lg px-2 text-[11px] font-semibold tracking-[.08em] text-primary hover:bg-accent"
                >
                  {t("addEvent.change")}
                </button>
              </div>
              <PlayerChoices groups={groups} onSelect={(id) => void add(id)} />
              {failed && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {t("addEvent.addFailed")}
                </p>
              )}
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
