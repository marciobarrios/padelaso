"use client";

import { useTranslations } from "next-intl";
import { ImageDown } from "lucide-react";
import { cardImagePath, type CardFormat } from "@padelaso/data/cards";
import { buttonVariants } from "@/components/ui/button";

const FORMATS = ["story", "square"] as const satisfies readonly CardFormat[];

/**
 * The finished match's image card (MAR-477), 9:16 or 1:1, opened as a PNG the
 * browser can save or share. The share sheet comes with MAR-481.
 */
export function MatchShareImage({ groupId, matchId }: { groupId: string; matchId: string }) {
  const t = useTranslations("matches.shareCard");
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
        <span className="mr-1">📸</span> {t("title")}
      </h3>
      <div className="grid grid-cols-2 gap-2">
        {FORMATS.map((format) => (
          <a
            key={format}
            href={cardImagePath({ card: "match", groupId, format, params: { match: matchId } })}
            target="_blank"
            rel="noopener"
            className={buttonVariants({ variant: "outline", className: "min-h-11" })}
          >
            <ImageDown className="size-4 mr-1.5" aria-hidden="true" />
            {t(format)}
          </a>
        ))}
      </div>
    </div>
  );
}
