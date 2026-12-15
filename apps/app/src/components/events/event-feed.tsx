"use client";

import { useTranslations } from "next-intl";
import { MatchEvent, Player, MatchEventId, MatchEventType } from "@padelaso/domain/types";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { X } from "lucide-react";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

interface EventFeedProps {
  events: MatchEvent[];
  playerMap: Map<string, Player>;
  loaded?: boolean;
  onRemove?: (eventId: MatchEventId) => void;
}

export function EventFeed({
  events,
  playerMap,
  loaded = true,
  onRemove,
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
            className={cn("flex items-center gap-3 px-3 py-3", index > 0 && "border-t-[1.5px] border-border")}
          >
            <span
              aria-hidden="true"
              className={cn("grid size-[42px] shrink-0 place-items-center rounded-xl text-xl", tileColor(event.type))}
            >
              {config.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold">{label}</p>
              {player && (
                <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                  <PlayerAvatar emoji={player.emoji} size="xs" />
                  <span className="truncate">{player.name}</span>
                </p>
              )}
            </div>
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

const tiles = ["bg-[#c9f5e2]", "bg-sun", "bg-[#ffd0e6]", "bg-[#b9c8ff]"];

/** Cape's tile colours, steady per event type so the same moment always looks the same. */
function tileColor(type: MatchEventType) {
  const index = EVENT_CONFIGS.findIndex((config) => config.type === type);
  return tiles[Math.max(index, 0) % tiles.length];
}
