"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Share2, X } from "lucide-react";
import { matchCardVersion, recordCardShare } from "@padelaso/data/cards";
import { createMatchInviteLinks } from "@padelaso/data/queries";
import { invitePath, matchInviteMessage, matchInviteShareText, whatsAppShareUrl, type MatchInviteLink } from "@padelaso/domain/invites";
import type { Group, Match, Player } from "@padelaso/domain/types";
import { canShareFiles, fetchCardFile } from "@/components/cards/share-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useMessage } from "@/i18n/message";
import { settled } from "@/lib/optimistic";
import { getBrowserClient } from "@/lib/supabase";

const storageKey = (groupId: string) => `padelaso:match-invite-dismissed:${groupId}`;
const subscribe = () => () => {};

/** The players this browser stopped asking about, comma-separated. */
function storedDismissed(groupId: string): string {
  try {
    return localStorage.getItem(storageKey(groupId)) ?? "";
  } catch {
    return "";
  }
}

interface MatchInvitePromptProps {
  group: Group;
  match: Match;
  /** The match's four players; those without an account are invited. */
  players: Player[];
}

/**
 * «Manda el resultado a tu grupo» (MAR-548): the match's image with a join
 * link for each of its players without an account. Dismissing it stops asking
 * about those players; a match with someone new asks again.
 */
export function MatchInvitePrompt({ group, match, players }: MatchInvitePromptProps) {
  // Null on the server and until storage is read, so it never flashes.
  const stored = useSyncExternalStore(subscribe, () => storedDismissed(group.id), () => null);
  const [dismissed, setDismissed] = useState(false);
  const pending = players.filter((player) => !player.userId);
  if (stored === null || dismissed || pending.every(({ id }) => stored.includes(id))) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey(group.id), [...new Set([...(stored ? stored.split(",") : []), ...pending.map(({ id }) => id)])].join(","));
    } catch {
      // Without storage it stays hidden until the match opens again.
    }
  }

  // Someone linked meanwhile needs no link, and a corrected match needs a new image: start again.
  return <PromptCard key={`${pending.map(({ id }) => id)} ${matchCardVersion(match)}`} group={group} matchId={match.id} pending={pending} onDismiss={dismiss} />;
}

function PromptCard({ group, matchId, pending, onDismiss }: { group: Group; matchId: string; pending: Player[]; onDismiss: () => void }) {
  const t = useTranslations("matches.invite");
  const tShare = useTranslations("cards.share");
  const tInvite = useTranslations("groups.invite");
  const m = useMessage();
  const [ready, setReady] = useState<{ links: MatchInviteLink[]; image: { file: File; url: string } | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [request] = useState({ group, matchId, pending });

  // Both made before the tap: Safari only opens the share sheet straight from it. The links are
  // the same each time (one open token per player and sender), so opening the match again adds none.
  useEffect(() => {
    const controller = new AbortController();
    let preview: string | null = null;
    const { group, matchId, pending } = request;
    // A match just recorded opens before it's saved: wait for it, and for the players typed into it.
    void settled().then(async () => {
      if (controller.signal.aborted) return;
      const [links, file] = await Promise.all([
        createMatchInviteLinks(getBrowserClient(), group.inviteCode, pending, (code, token) =>
          new URL(invitePath(code, token), window.location.origin).toString()),
        fetchCardFile({ card: "match", groupId: group.id, params: { match: matchId }, format: "square" }, controller.signal).catch(() => null),
      ]);
      if (controller.signal.aborted) return;
      if (file) preview = URL.createObjectURL(file);
      setReady({ links, image: file && preview ? { file, url: preview } : null });
    });
    return () => {
      controller.abort();
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [request, attempt]);

  const image = ready?.image ?? null;
  const shareable = !!image && canShareFiles(image.file);

  async function send() {
    if (!ready) return;
    setFailed(false);
    const text = matchInviteMessage(m(matchInviteShareText(group)), ready.links);
    if (!image || !shareable) {
      window.open(whatsAppShareUrl(text), "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await navigator.share({ files: [image.file], text });
      void recordCardShare(getBrowserClient(), { groupId: group.id, card: "match", format: "square", action: "share", platform: "web" });
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFailed(true);
    }
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start gap-2">
          <div className="flex-1 space-y-1">
            <h2 className="font-heading text-[22px] font-extrabold">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("prompt", { count: pending.length, player: pending[0].name })}</p>
          </div>
          <Button variant="ghost" size="icon" className="-mt-1 -mr-1 size-11 shrink-0" aria-label={tInvite("dismiss")} onClick={onDismiss}>
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="mx-auto flex aspect-square w-full max-w-64 items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted">
          {image ? (
            // A blob URL of the card the server drew; next/image can't optimise it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image.url} alt={tShare("previewAlt")} className="size-full object-contain" />
          ) : ready ? (
            // The message can still be sent on its own.
            <div className="space-y-2 p-4 text-center">
              <p className="text-sm text-muted-foreground">{tShare("loadFailed")}</p>
              <Button
                variant="outline"
                onClick={() => {
                  setReady(null);
                  setAttempt((value) => value + 1);
                }}
              >
                {tShare("retry")}
              </Button>
            </div>
          ) : (
            <p className="animate-pulse px-4 text-center text-sm text-balance text-muted-foreground" role="status">
              {tShare("loading")}
            </p>
          )}
        </div>
        <Button size="lg" className="w-full" disabled={!ready} onClick={() => void send()}>
          <Share2 aria-hidden="true" />
          {t("send")}
        </Button>
        {image && !shareable && <p className="text-center text-xs text-muted-foreground">{t("textOnly")}</p>}
        {failed && (
          <p role="alert" className="text-center text-sm text-destructive">
            {t("failed")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
