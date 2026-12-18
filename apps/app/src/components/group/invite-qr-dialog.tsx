"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { qrCode } from "@padelaso/domain/qr";
import type { Group } from "@padelaso/domain/types";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * An invite link as a large QR code for friends standing next to you (MAR-551).
 * Always black on white, in dark mode too: cameras read it best that way.
 */
export function InviteQrDialog({
  open,
  onOpenChange,
  group,
  url,
  hint,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: Pick<Group, "name" | "emoji">;
  url: string;
  hint: string;
}) {
  const t = useTranslations("groups.invite");
  const { size, path } = useMemo(() => qrCode(url), [url]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 p-4">
        <DialogHeader className="px-10 text-center">
          <DialogTitle className="break-words">
            {group.emoji} {group.name}
          </DialogTitle>
        </DialogHeader>
        <svg
          role="img"
          aria-label={t("qrLabel", { name: group.name })}
          viewBox={`0 0 ${size} ${size}`}
          shapeRendering="crispEdges"
          className="w-full max-h-[70dvh] rounded-xl bg-white"
        >
          <path d={path} fill="black" />
        </svg>
        <DialogDescription className="text-center text-base">{hint}</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
