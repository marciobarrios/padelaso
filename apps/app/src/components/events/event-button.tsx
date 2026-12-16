"use client";

import { EventConfig } from "@padelaso/domain/events";
import { cn } from "@/lib/utils";
import { useMessage } from "@/i18n/message";
import { eventTile } from "./event-tile";

interface EventButtonProps {
  config: EventConfig;
  count: number;
  onPress: () => void;
}

export function EventButton({ config, count, onPress }: EventButtonProps) {
  const m = useMessage();
  return (
    <button
      type="button"
      onClick={onPress}
      className="relative flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-[14px] border-[2.5px] border-line bg-card px-1 py-2 text-center text-xs font-bold leading-tight shadow-[3px_3px_0_var(--line)] transition-transform active:translate-x-0.5 active:translate-y-0.5 active:shadow-none motion-reduce:transition-none dark:shadow-none"
    >
      <span aria-hidden="true" className={cn("grid size-[38px] place-items-center rounded-[11px] text-xl", eventTile(config.type))}>
        {config.emoji}
      </span>
      <span className="line-clamp-2">{m(config.label)}</span>
      {count > 0 && (
        <span className="absolute -top-2 -right-1.5 grid h-[22px] min-w-[22px] place-items-center rounded-full border-2 border-ink bg-sun px-1 font-mono text-[11px] font-bold text-ink">
          {count}
        </span>
      )}
    </button>
  );
}
