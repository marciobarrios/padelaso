"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { cardImagePath } from "@padelaso/data/cards";
import { Button } from "@/components/ui/button";

type Status = "idle" | "preparing" | "ready" | "downloaded" | "failed";

/**
 * «Compartir imagen» (MAR-480): the closed season's recap card as a 9:16 PNG,
 * shared as a file where the browser can (the phone's share sheet, then
 * WhatsApp), downloaded otherwise. The card comes from the members-only
 * endpoint with the session cookie, so it never has a public URL.
 */
export function ShareSeasonImageButton({ groupId, season }: { groupId: string; season: string }) {
  const t = useTranslations("awards.recapCard");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>("idle");

  async function share() {
    let image = file;
    if (!image) {
      setStatus("preparing");
      try {
        const response = await fetch(cardImagePath({ card: "season-recap", groupId, format: "story", params: { season } }));
        if (!response.ok) throw new Error(`card ${response.status}`);
        image = new File([await response.blob()], `padelaso-${season}.png`, { type: "image/png" });
        setFile(image);
      } catch {
        setStatus("failed");
        return;
      }
    }
    if (navigator.canShare?.({ files: [image] })) {
      try {
        await navigator.share({ files: [image] });
        setStatus("idle");
        return;
      } catch (error) {
        const name = error instanceof DOMException ? error.name : null;
        if (name === "AbortError") return setStatus("idle"); // Closed the share sheet.
        // Waiting for the image can use up the tap that allows sharing (Safari):
        // the image is kept, so the next tap shares it at once. Failing again, download it.
        if (name === "NotAllowedError" && status !== "ready") return setStatus("ready");
      }
    }
    const url = URL.createObjectURL(image);
    const link = document.createElement("a");
    link.href = url;
    link.download = image.name;
    link.click();
    URL.revokeObjectURL(url);
    setStatus("downloaded");
  }

  return (
    <div className="space-y-1">
      <Button variant="outline" className="min-h-11 w-full" onClick={share} disabled={status === "preparing"}>
        <ImageIcon className="size-4" aria-hidden="true" />
        {status === "preparing" ? t("preparing") : t("share")}
      </Button>
      <p role="status" className="text-center text-xs text-muted-foreground">
        {status === "failed" ? t("failed") : status === "downloaded" ? t("downloaded") : status === "ready" ? t("ready") : null}
      </p>
    </div>
  );
}
