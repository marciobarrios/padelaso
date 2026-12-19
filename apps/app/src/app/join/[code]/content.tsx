"use client";

import { Ball } from "@/components/layout/ball";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useTranslations } from "next-intl";
import { inviteCodeFailure, invitePath, memberCountLabel } from "@padelaso/domain/invites";
import type { GroupInvitePreview, PlayerInvite } from "@padelaso/data/queries";
import { useMessage } from "@/i18n/message";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { invalidate, keys, matchAll } from "@/lib/db-hooks";
import { joinGroupByCode, joinGroupByPlayerInvite } from "@/lib/supabase-mutations";
import { cn, whoAreYouPath } from "@/lib/utils";

/**
 * Remembers, in this tab only, that the visitor tapped «Unirme» before being
 * sent to sign in. Back from Google, the page joins without a second tap. A
 * crafted link can't set it, so opening a link never joins anyone by itself.
 */
const JOIN_INTENT_KEY = "padelaso:join-intent";

type JoinChoice = "plain" | "personal";

/**
 * Keyed by the exact link, token included, so another personal link never
 * joins by itself. Also keeps which join was tapped: a plain «Unirme» on a
 * personal link that wasn't linking stays plain, even if its player became
 * free during sign-in (MAR-407).
 */
function rememberJoinIntent(link: string, choice: JoinChoice) {
  try {
    sessionStorage.setItem(JOIN_INTENT_KEY, JSON.stringify({ link, choice }));
  } catch {
    // Without storage the visitor taps «Unirme» once more after signing in.
  }
}

function takeJoinIntent(link: string): JoinChoice | null {
  try {
    const stored = sessionStorage.getItem(JOIN_INTENT_KEY);
    sessionStorage.removeItem(JOIN_INTENT_KEY);
    const intent: unknown = stored ? JSON.parse(stored) : null;
    if (typeof intent !== "object" || intent === null) return null;
    const { link: storedLink, choice } = intent as { link?: unknown; choice?: unknown };
    if (storedLink !== link) return null;
    return choice === "personal" ? "personal" : "plain";
  } catch {
    return null;
  }
}

type Status = "idle" | "joining" | "signing-in" | "opening";

interface InviteContentProps {
  code: string;
  preview: GroupInvitePreview;
  signedIn: boolean;
  /** Set when the signed-in visitor already belongs to this group. */
  memberGroupId: string | null;
  /** The link's personal invite token (`?p=`), whether or not it still links. */
  playerToken?: string | null;
  /** The personal invite behind playerToken while it still links its player (MAR-309). */
  personal?: PlayerInvite | null;
}

export function InviteContent({ code, preview, signedIn, memberGroupId, playerToken = null, personal = null }: InviteContentProps) {
  const t = useTranslations("join");
  const tInvites = useTranslations("invites");
  const m = useMessage();
  const router = useRouter();
  const { signInWithGoogle } = useAuth();
  const { setActiveGroup, setActiveGroupId } = useGroup();
  /** A member with no player here: the link offers its player instead of opening the group (MAR-641). */
  const claiming = !!memberGroupId && !!personal;
  const [status, setStatus] = useState<Status>(memberGroupId && !claiming ? "opening" : "idle");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const link = invitePath(code, playerToken);

  async function join(choice: JoinChoice) {
    setStatus("joining");
    setError(null);
    try {
      if (choice === "personal" && personal && playerToken) {
        const { group, linkedPlayerId } = await joinGroupByPlayerInvite(code, playerToken);
        if (!claiming) {
          posthog.capture("group_joined", {
            group_id: group.id,
            source: "invite_link",
            method: "personal_invite",
            player_linked: !!linkedPlayerId,
          });
        } else if (linkedPlayerId) {
          posthog.capture("player_claimed", { group_id: group.id, method: "personal_invite" });
        }
        invalidate(keys.groups());
        invalidate(matchAll.players);
        setActiveGroup(group);
        // Linked already: no «¿Quién eres?». Fell back (used meanwhile): ask.
        router.replace(linkedPlayerId ? "/" : whoAreYouPath(group.id));
        return;
      }
      const group = await joinGroupByCode(code);
      posthog.capture("group_joined", { group_id: group.id, source: "invite_link", method: "invite_code" });
      invalidate(keys.groups());
      setActiveGroup(group);
      router.replace(whoAreYouPath(group.id));
    } catch (e) {
      const failure = inviteCodeFailure(e);
      setError(
        failure === "too-many-attempts"
          ? tInvites("tooManyAttempts")
          : failure === "unknown-code"
            ? t("noLongerValid")
            : t(claiming ? "who.failed" : "joinFailed"),
      );
      setStatus("idle");
    }
  }

  function openGroup(groupId: string) {
    setActiveGroupId(groupId);
    router.replace("/");
  }

  useEffect(() => {
    if (started.current) return;
    if (memberGroupId && !claiming) {
      started.current = true;
      takeJoinIntent(link);
      openGroup(memberGroupId);
    } else if (signedIn) {
      const choice = takeJoinIntent(link);
      // A member who tapped a plain «Unirme» never chose the player: ask.
      if (choice === "personal" || (choice && !claiming)) {
        started.current = true;
        void join(choice);
      }
    }
    // Runs once per page load; join() and the router are stable enough here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleJoin() {
    const choice: JoinChoice = personal ? "personal" : "plain";
    if (signedIn) {
      await join(choice);
      return;
    }
    setStatus("signing-in");
    rememberJoinIntent(link, choice);
    try {
      await signInWithGoogle(link);
    } catch {
      setError(t("signInFailed"));
      setStatus("idle");
    }
  }

  const busy = status !== "idle";
  const label = {
    idle: claiming ? t("button.claim", { player: personal.playerName }) : personal ? t("button.idleAs", { player: personal.playerName }) : t("button.idle"),
    joining: claiming ? t("who.linking") : t("button.joining"),
    "signing-in": t("button.signingIn"),
    opening: t("button.opening"),
  }[status];

  return (
    <main className="court-cover min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8 text-center">
        <div className="space-y-2">
          <Ball size={96} />
          {personal && !claiming ? (
            <p className="text-sm text-muted-foreground text-balance">
              {personal.inviterName
                ? t("invitedAs", { inviter: personal.inviterName, group: preview.name, player: personal.playerName })
                : t("invitedAsNoInviter", { group: preview.name, player: personal.playerName })}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {memberGroupId ? t("alreadyMember") : t("invited")}
            </p>
          )}
          <h1 className="text-3xl font-bold font-heading text-balance break-words">
            {preview.name}
          </h1>
          <p className="text-sm text-muted-foreground text-balance">
            {claiming
              ? t("claimIntro", { player: personal.playerName })
              : t("membersOnPadelaso", { members: m(memberCountLabel(preview.memberCount)) })}
          </p>
        </div>

        <div className="space-y-3">
          <Button
            size="lg"
            className="w-full h-14 text-lg"
            onClick={handleJoin}
            disabled={busy}
            aria-busy={busy}
          >
            {label}
          </Button>
          {!signedIn && !memberGroupId && (
            <p className="text-xs text-muted-foreground">
              {t("googleAccount")}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {claiming && (
            <button
              type="button"
              onClick={() => openGroup(memberGroupId)}
              disabled={busy}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              {t("who.later")}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

/** An unknown code, or (tooManyAttempts) a visitor who tried too many wrong codes. */
export function InvalidInvite({ tooManyAttempts = false }: { tooManyAttempts?: boolean }) {
  const t = useTranslations("join");
  const tInvites = useTranslations("invites");
  return (
    <main className="court-cover min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6 text-center">
        <p className="text-6xl leading-none" aria-hidden="true">
          🤔
        </p>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold font-heading text-balance">
            {tooManyAttempts ? tInvites("tooManyAttempts") : t("invalid.title")}
          </h1>
          {!tooManyAttempts && (
            <p className="text-sm text-muted-foreground text-pretty">
              {t("invalid.body")}
            </p>
          )}
        </div>
        <Link
          href="/"
          className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}
        >
          {t("goToApp")}
        </Link>
      </div>
    </main>
  );
}
