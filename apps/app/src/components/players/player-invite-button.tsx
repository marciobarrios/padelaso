"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUpRight, MessageCircle, QrCode } from "lucide-react";
import { invitePath, personalInviteShareText, whatsAppShareUrl } from "@padelaso/domain/invites";
import type { Player } from "@padelaso/domain/types";
import { Button } from "@/components/ui/button";
import { useGroup } from "@/components/group/group-provider";
import { InviteQrDialog } from "@/components/group/invite-qr-dialog";
import { useMessage } from "@/i18n/message";
import { createPlayerInvite } from "@/lib/supabase-mutations";
import { cn } from "@/lib/utils";

/**
 * «Invitar a Juan por WhatsApp» (MAR-309): opens WhatsApp with a personal
 * invite link, so the friend who joins with it is linked to this player. The
 * token is made on tap, not on render, so viewing a list writes nothing.
 * Under it, «Mostrar QR» shows the same link as a code to scan (MAR-551).
 * `compact` is the quiet version for rows in the players list: a short
 * uppercase link with an arrow, since it leaves the app for WhatsApp.
 */
export function PlayerInviteButton({ player, compact = false }: { player: Pick<Player, "id" | "name">; compact?: boolean }) {
  const t = useTranslations("players.invite");
  const tInvite = useTranslations("groups.invite");
  const m = useMessage();
  const { activeGroup } = useGroup();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  async function personalUrl() {
    const { token, inviteCode } = await createPlayerInvite(player.id);
    return new URL(invitePath(inviteCode, token), window.location.origin).toString();
  }

  async function invite() {
    if (!activeGroup || busy) return;
    // Open the tab inside the tap, or browsers block it once we've awaited.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setBusy(true);
    setFailed(false);
    try {
      const whatsApp = whatsAppShareUrl(m(personalInviteShareText(activeGroup, player.name)), await personalUrl());
      if (tab) tab.location.href = whatsApp;
      else window.location.href = whatsApp;
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function showQr() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      // Asked on every tap, so the code follows a «Nuevo código» made meanwhile.
      setQrUrl(await personalUrl());
      setQrOpen(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const label = t("whatsapp", { name: player.name });
  const error = failed && (
    <p role="alert" className="text-sm text-destructive text-center">
      {t("failed")}
    </p>
  );

  if (compact) {
    // A row has no room for the error line: the link turns red and says it.
    const compactLabel = failed ? t("failed") : label;
    return (
      <button
        type="button"
        onClick={invite}
        disabled={busy}
        aria-busy={busy}
        aria-label={compactLabel}
        title={compactLabel}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-1 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50",
          failed ? "text-destructive" : "text-court dark:text-primary",
        )}
      >
        {t("short")}
        <ArrowUpRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <Button variant="outline" className="w-full" onClick={invite} disabled={busy} aria-busy={busy}>
        <MessageCircle className="size-4 mr-2" aria-hidden="true" />
        {label}
      </Button>
      <Button variant="outline" className="w-full" onClick={showQr} disabled={busy || !activeGroup} aria-busy={busy}>
        <QrCode className="size-4 mr-2" aria-hidden="true" />
        {tInvite("showQr")}
      </Button>
      {error}
      {activeGroup && qrUrl && (
        <InviteQrDialog
          open={qrOpen}
          onOpenChange={setQrOpen}
          group={activeGroup}
          url={qrUrl}
          hint={t("qrHint", { name: player.name })}
        />
      )}
    </div>
  );
}
