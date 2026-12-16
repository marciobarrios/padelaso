"use client";

import { useTranslations } from "next-intl";
import { MatchEvent, Player, MatchEventId } from "@padelaso/domain/types";
import { getEventConfig } from "@padelaso/domain/events";
import { eventTile } from "./event-tile";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { X } from "lucide-react";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

interface EventFeedProps {
  events: MatchEvent[];
  playerMap: Map<string, Player>;
  loaded?: boolean;
  onRemove?: (eventId: MatchEventId) => void;
  /** The events shown before the last add: any other one just arrived and bounces in. */
  known?: ReadonlySet<string> | null;
}

export function EventFeed({
  events,
  playerMap,
  loaded = true,
  onRemove,
  known = null,
}: EventFeedProps) {
  const t = useTranslations("matches");
  const m = useMessage();
  if (!loaded) return null;

  if (events.length === 0) {
    return (
      <p className="text-center text-muted-foreground py-6 text-sm">
        {t("events.empty")}
      </p>
    );
  }

  const sorted = [...events].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return (
    <ul className="overflow-hidden rounded-[18px] border-[3px] border-line bg-card shadow-print">
      {sorted.map((event, index) => {
        const config = getEventConfig(event.type);
        const player = playerMap.get(event.playerId);
        const label = m(config.label);
        return (
          <li
            key={event.id}
            className={cn(
              "flex items-center gap-3 px-3 py-2.5",
              index > 0 && "border-t-[1.5px] border-border",
              known && !known.has(event.id) && "event-arrive",
            )}
          >
            <span
              aria-hidden="true"
              className={cn("grid size-9 shrink-0 place-items-center rounded-[10px] text-lg", eventTile(event.type))}
            >
              {config.emoji}
            </span>
            <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 text-[15px] font-semibold leading-5">
              {player ? (
                t.rich("events.by", {
                  event: label,
                  name: player.name,
                  player: (name) => (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap font-bold">
                      <PlayerAvatar emoji={player.emoji} size="xs" className="size-5 text-[11px]" />
                      {name}
                    </span>
                  ),
                })
              ) : (
                <span className="font-bold">{label}</span>
              )}
            </p>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(event.id)}
                aria-label={t("events.remove", { event: label })}
                className="-m-1.5 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-destructive"
              >
                <span className="grid size-[30px] place-items-center rounded-full bg-muted">
                  <X className="size-3.5" strokeWidth={2.6} aria-hidden="true" />
                </span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

