"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Check, Link2, MessageCircle, QrCode, Share2 } from "lucide-react";
import { invitePath, inviteShareText, whatsAppShareUrl } from "@padelaso/domain/invites";
import type { Group } from "@padelaso/domain/types";
import { InviteQrDialog } from "@/components/group/invite-qr-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

type InviteGroup = Pick<Group, "name" | "emoji" | "inviteCode">;

const subscribe = () => () => {};

/** The full invite link; null while rendering on the server. */
function useInviteUrl(code: string): string | null {
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => null);
  return origin && new URL(invitePath(code), origin).toString();
}

/** Phones (and some desktop browsers) have a share sheet; the rest don't. */
function useCanShare(): boolean {
  return useSyncExternalStore(subscribe, () => typeof navigator.share === "function", () => false);
}

/**
 * Ways to send a group's invite link: WhatsApp first, then copying the link or
 * showing its QR code, then the phone's share sheet when there is one. Used after creating a group,
 * on Home and in the group's settings. `compact` is the quieter row for Home,
 * where «Nuevo partido» stays the main button.
 */
export function InviteActions({ group, compact = false }: { group: InviteGroup; compact?: boolean }) {
  const t = useTranslations("groups.invite");
  const m = useMessage();
  // Home's two buttons share a phone-wide row: smaller text keeps each label on one line,
  // and a label that still doesn't fit moves its button to a row of its own.
  const compactButton = "grow basis-36 px-3 text-sm whitespace-nowrap";
  const url = useInviteUrl(group.inviteCode);
  const canShare = useCanShare();
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const text = m(inviteShareText(group));

  async function copyLink() {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (!url) return;
    try {
      await navigator.share({ title: t("shareTitle", { name: group.name }), text, url });
    } catch {
      // Closing the share sheet rejects; nothing to do.
    }
  }

  const whatsApp = (
    <a
      href={url ? whatsAppShareUrl(text, url) : undefined}
      target="_blank"
      rel="noopener noreferrer"
      className={
        compact
          ? cn(buttonVariants({ variant: "secondary", size: "lg" }), compactButton)
          : cn(buttonVariants({ size: "lg" }), "w-full h-12 text-base")
      }
    >
      <MessageCircle className={compact ? undefined : "size-5"} aria-hidden="true" />
      {t(compact ? "whatsappShort" : "whatsapp")}
    </a>
  );
  const copy = (
    <Button variant="outline" size="lg" className={compact ? compactButton : "grow basis-36"} onClick={copyLink} disabled={!url}>
      {copied ? <Check className="text-primary" aria-hidden="true" /> : <Link2 aria-hidden="true" />}
      <span aria-live="polite">{copied ? t("linkCopied") : t("copyLink")}</span>
    </Button>
  );

  if (compact) {
    return (
      <div className="flex flex-wrap gap-2">
        {whatsApp}
        {copy}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {whatsApp}
      <div className="flex flex-wrap gap-2">
        {copy}
        <Button variant="outline" size="lg" className="grow basis-36" onClick={() => setQrOpen(true)} disabled={!url}>
          <QrCode aria-hidden="true" />
          {t("showQr")}
        </Button>
        {canShare && (
          <Button variant="outline" size="lg" className="grow basis-36" onClick={share} disabled={!url}>
            <Share2 aria-hidden="true" />
            {t("moreOptions")}
          </Button>
        )}
      </div>
      {url && <InviteQrDialog open={qrOpen} onOpenChange={setQrOpen} group={group} url={url} hint={t("qrHint")} />}
    </div>
  );
}
