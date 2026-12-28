"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImageIcon, Link2, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { cardImagePath, recordCardShare, SHARE_FORMATS, type CardImageRequest, type CardShareEvent, type ShareFormat } from "@padelaso/data/cards";
import { isSampleGroup } from "@padelaso/domain/groups";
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
  /** Told when the sheet opens or closes (the Wrapped story pauses meanwhile). */
  onOpenChange?: (open: boolean) => void;
  /** Extra classes for the trigger, merged over the outline button. */
  className?: string;
  /** The yellow main button where sharing is the page's first action. */
  primary?: boolean;
}

type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; file: File; url: string };

/** The card's PNG as a file, from the members-only card route. */
export async function fetchCardFile(request: Omit<CardImageRequest, "format"> & { format: ShareFormat }, signal: AbortSignal): Promise<File> {
  const response = await fetch(cardImagePath(request), { signal, credentials: "same-origin" });
  if (!response.ok) throw new Error(`card ${response.status}`);
  return new File([await response.blob()], `padelaso-${request.card}-${request.format}.png`, { type: "image/png" });
}

/** Whether this browser can hand an image file to the system share sheet. */
export function canShareFiles(file: File): boolean {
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
export function ShareCardButton(props: ShareCardProps) {
  const t = useTranslations("cards.share");
  // The cards and the link back are for a group's members, and the sample has none.
  if (isSampleGroup(props.groupId)) return null;
  return (
    <Drawer onOpenChange={props.onOpenChange}>
      <DrawerTrigger asChild>
        <Button variant={props.primary ? "default" : "outline"} className={cn("min-h-11 w-full", props.className)}>
          <ImageIcon className="size-4" aria-hidden="true" />
          {t("button")}
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{t("title")}</DrawerTitle>
          <DrawerDescription>{t("description")}</DrawerDescription>
        </DrawerHeader>
        {/* Mounted only while the sheet is open; a different card starts afresh. */}
        <ShareSheetBody key={JSON.stringify([props.card, props.groupId, props.params ?? {}])} {...props} />
      </DrawerContent>
    </Drawer>
  );
}

function ShareSheetBody({ card, groupId, params, link }: ShareCardProps) {
  const t = useTranslations("cards.share");
  const [format, setFormat] = useState<ShareFormat>("story");
  const [images, setImages] = useState<Partial<Record<ShareFormat, Loaded>>>({});
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const previews = useRef<string[]>([]);
  const image = images[format];
  const [request] = useState(() => ({ card, groupId, params: params ?? {} }));

  // The PNG is fetched when the sheet opens, before «Compartir»: Safari only
  // opens the share sheet straight from the tap, with no download in between.
  useEffect(() => {
    if (images[format]) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marks the size as loading as its fetch starts
    setImages((current) => ({ ...current, [format]: { status: "loading" } }));
    fetchCardFile({ ...request, format }, controller.signal)
      .then((file) => {
        const url = URL.createObjectURL(file);
        previews.current.push(url);
        setImages((current) => ({ ...current, [format]: { status: "ready", file, url } }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setImages((current) => ({ ...current, [format]: { status: "failed" } }));
      });
    return () => {
      controller.abort();
      // A size left before its image arrived loads again when it's picked again.
      setImages((current) => (current[format]?.status === "loading" ? { ...current, [format]: undefined } : current));
    };
    // `images` is read only to skip sizes already fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, attempt, request]);

  // Free the previews when the sheet closes.
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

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
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-4">
      <div role="radiogroup" aria-label={t("formatLabel")} className="grid grid-cols-2 gap-1 rounded-full border-[3px] border-line bg-card p-1">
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
              "min-h-11 rounded-full text-sm font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              format === option ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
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
          format === "story" ? "aspect-[9/16] h-[min(36dvh,22rem)]" : "aspect-square h-[min(30dvh,16rem)]",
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
          <p className="animate-pulse px-4 text-center text-sm text-balance text-muted-foreground" role="status">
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
          <Button variant="outline" className="min-h-11 gap-1.5 px-2 text-sm" disabled={!ready} onClick={() => ready && save(ready)}>
            <Download className="size-4" aria-hidden="true" />
            {t("save")}
          </Button>
          <Button variant="outline" className="min-h-11 gap-1.5 px-2 text-sm" onClick={() => void copyLink()}>
            <Link2 className="size-4" aria-hidden="true" />
            {t("copyLink")}
          </Button>
        </div>
        <p role="status" className="min-h-4 text-center text-xs text-muted-foreground">
          {status}
        </p>
      </div>
    </div>
  );
}
