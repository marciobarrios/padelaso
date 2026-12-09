"use client";

import { useEffect, useState } from "react";
import { Download, ImageIcon, Link2, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { cardImagePath, recordCardShare, SHARE_FORMATS, type CardShareEvent, type ShareFormat } from "@padelaso/data/cards";
import { shareLinkPath, type ShareTarget } from "@padelaso/domain/share-links";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { getBrowserClient } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export interface ShareCardProps {
  /** The card's route name, as in `/api/cards/<card>`. */
  card: string;
  groupId: string;
  /** The card's own query parameters (the match, the season, …). */
  params?: Record<string, string>;
  /** What the link that goes with the image opens. */
  link: ShareTarget;
}

type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; file: File; url: string };

/** Whether this browser can hand an image file to the system share sheet. */
function canShareFiles(file: File): boolean {
  try {
    return typeof navigator.share === "function" && navigator.canShare?.({ files: [file] }) === true;
  } catch {
    return false;
  }
}

/**
 * «Compartir imagen» (MAR-481): a sheet with the card's preview, the 9:16 or
 * 1:1 choice, and «Compartir» to the system share sheet with the image and a
 * link back. Browsers that can't share files get «Guardar imagen» and
 * «Copiar enlace» instead. The PNG comes from the members-only card route.
 */
export function ShareCardButton({ card, groupId, params, link }: ShareCardProps) {
  const t = useTranslations("cards.share");
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [images, setImages] = useState<Partial<Record<ShareFormat, Loaded>>>({});
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const image = images[format];
  const paramsKey = JSON.stringify(params ?? {});

  // The PNG is fetched when the sheet opens, before «Compartir»: Safari only
  // opens the share sheet straight from the tap, with no download in between.
  useEffect(() => {
    if (!open || images[format]) return;
    const controller = new AbortController();
    setImages((current) => ({ ...current, [format]: { status: "loading" } }));
    const path = cardImagePath({ card, groupId, format, params: JSON.parse(paramsKey) as Record<string, string> });
    fetch(path, { signal: controller.signal, credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`card ${response.status}`);
        const blob = await response.blob();
        const file = new File([blob], `padelaso-${card}-${format}.png`, { type: "image/png" });
        setImages((current) => ({ ...current, [format]: { status: "ready", file, url: URL.createObjectURL(file) } }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setImages((current) => ({ ...current, [format]: { status: "failed" } }));
      });
    return () => controller.abort();
    // `images` is read only to skip formats already fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, format, card, groupId, paramsKey, attempt]);

  // Free the previews when the sheet closes; they're fetched again next time.
  useEffect(() => {
    if (open) return;
    setImages((current) => {
      for (const loaded of Object.values(current)) if (loaded?.status === "ready") URL.revokeObjectURL(loaded.url);
      return {};
    });
    setStatus(null);
  }, [open]);

  const linkUrl = () => new URL(shareLinkPath(link), window.location.origin).toString();
  const record = (action: CardShareEvent["action"]) =>
    void recordCardShare(getBrowserClient(), { groupId, card, format, action, platform: "web" });

  async function share(file: File) {
    setStatus(null);
    try {
      await navigator.share({ files: [file], text: t("text", { url: linkUrl() }) });
      record("share");
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus(t("shareFailed"));
    }
  }

  function save(loaded: Extract<Loaded, { status: "ready" }>) {
    const anchor = document.createElement("a");
    anchor.href = loaded.url;
    anchor.download = loaded.file.name;
    anchor.click();
    record("save");
  }

  async function copyLink() {
    const url = linkUrl();
    try {
      await navigator.clipboard.writeText(url);
      setStatus(t("linkCopied"));
      record("copy_link");
    } catch {
      setStatus(t("copyFailed", { url }));
    }
  }

  const ready = image?.status === "ready" ? image : null;
  const shareable = ready ? canShareFiles(ready.file) : false;

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <Button variant="outline" className="min-h-11 w-full">
          <ImageIcon className="size-4" aria-hidden="true" />
          {t("button")}
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t("title")}</DrawerTitle>
          <DrawerDescription>{t("description")}</DrawerDescription>
        </DrawerHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-6">
          <div role="radiogroup" aria-label={t("formatLabel")} className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1">
            {SHARE_FORMATS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={format === option}
                onClick={() => {
                  setFormat(option);
                  setStatus(null);
                }}
                className={cn(
                  "min-h-11 rounded-full text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  format === option ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`formats.${option}`)}
              </button>
            ))}
          </div>

          <div
            className={cn(
              "mx-auto flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted",
              // Sized by height, so the whole card fits on a phone with the buttons below it.
              format === "story" ? "aspect-[9/16] h-[min(44dvh,26rem)]" : "aspect-square h-[min(36dvh,18rem)]",
            )}
          >
            {ready ? (
              // A blob URL of the card the server drew; next/image can't optimise it.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={ready.url} alt={t("previewAlt")} className="size-full object-contain" />
            ) : image?.status === "failed" ? (
              <div className="space-y-2 p-4 text-center">
                <p className="text-sm text-muted-foreground">{t("loadFailed")}</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setImages((current) => ({ ...current, [format]: undefined }));
                    setAttempt((value) => value + 1);
                  }}
                >
                  {t("retry")}
                </Button>
              </div>
            ) : (
              <p className="animate-pulse text-sm text-muted-foreground" role="status">
                {t("loading")}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            {shareable && ready && (
              <Button className="min-h-11" onClick={() => void share(ready.file)}>
                <Share2 className="size-4" aria-hidden="true" />
                {t("share")}
              </Button>
            )}
            {ready && !shareable && <p className="text-center text-xs text-muted-foreground">{t("noFileShare")}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="min-h-11" disabled={!ready} onClick={() => ready && save(ready)}>
                <Download className="size-4" aria-hidden="true" />
                {t("save")}
              </Button>
              <Button variant="outline" className="min-h-11" onClick={() => void copyLink()}>
                <Link2 className="size-4" aria-hidden="true" />
                {t("copyLink")}
              </Button>
            </div>
            <p role="status" className="min-h-4 text-center text-xs text-muted-foreground">
              {status}
            </p>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
