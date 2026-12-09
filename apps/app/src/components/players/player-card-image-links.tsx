"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { cardImagePath, type CardFormat } from "@padelaso/data/cards";
import type { TimeRange } from "@padelaso/domain/stats";
import { useGroup } from "@/components/group/group-provider";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FORMATS = ["story", "square"] as const satisfies readonly CardFormat[];

/**
 * Downloads the player's cromo as a PNG (MAR-478), in 9:16 for stories and
 * 1:1 for the chat, for the same period as the cromo on screen. The session
 * cookie goes with the request, so only the group's members get it.
 */
export function PlayerCardImageLinks({ playerId, range = "all", since = null }: {
  playerId: string;
  range?: TimeRange;
  /** When `range` began on screen (ms), so the image counts the same matches. */
  since?: number | null;
}) {
  const t = useTranslations("players.cardImage");
  const { activeGroup } = useGroup();
  const labelId = useId();
  if (!activeGroup) return null;
  const params = { player: playerId, range, ...(range !== "all" && since !== null ? { since: String(since) } : {}) };

  return (
    <div role="group" aria-labelledby={labelId} className="mx-auto w-full max-w-sm space-y-2">
      <p id={labelId} className="text-center text-xs text-muted-foreground">
        {t("download")}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {FORMATS.map((format) => (
          <a
            key={format}
            className={cn(buttonVariants({ variant: "outline" }))}
            href={cardImagePath({ card: "player", groupId: activeGroup.id, format, params })}
            download={`padelaso-player-${format}.png`}
          >
            <Download className="size-4" aria-hidden="true" />
            {t(format)}
          </a>
        ))}
      </div>
    </div>
  );
}
