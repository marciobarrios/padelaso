"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useFormatter, useTranslations } from "next-intl";
import type { ScheduledMatchInvite } from "@padelaso/data/queries";
import { inviteCodeFailure, invitePath, scheduledMatchPath } from "@padelaso/domain/invites";
import type { ScheduledMatchState } from "@padelaso/domain/scheduled-matches";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { Ball } from "@/components/layout/ball";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { Button, buttonVariants } from "@/components/ui/button";
import { matchDay, matchTime } from "@/i18n/config";
import { invalidate, keys, matchAll } from "@/lib/db-hooks";
import { rememberJoinIntent, takeJoinIntent } from "@/lib/join-intent";
import { joinGroupByScheduledMatch } from "@/lib/supabase-mutations";
import { cn, homeMatchPath, whoAreYouPath } from "@/lib/utils";

/** A scheduled match's link, for someone outside its group: one tap signs in, joins and takes a spot (MAR-798). */
export function MatchInviteContent({ code, matchId, match, signedIn }: {
  code: string;
  matchId: string;
  match: ScheduledMatchInvite;
  signedIn: boolean;
}) {
  const t = useTranslations("join");
  const tMatch = useTranslations("join.match");
  const tInvites = useTranslations("invites");
  const upcoming = useTranslations("matches.upcoming");
  const card = useTranslations("matches.card");
  const format = useFormatter();
  const router = useRouter();
  const { user, signInWithGoogle } = useAuth();
  const { setActiveGroup } = useGroup();
  const [status, setStatus] = useState<"idle" | "joining" | "signing-in">("idle");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const link = scheduledMatchPath(code, matchId);

  async function join() {
    setStatus("joining");
    setError(null);
    try {
      const { group, playerId, spot } = await joinGroupByScheduledMatch(code, matchId, String(user?.user_metadata?.full_name ?? ""));
      posthog.capture("group_joined", { group_id: group.id, source: "invite_link", method: "scheduled_match", player_linked: !!playerId });
      invalidate(keys.groups());
      invalidate(matchAll.players);
      invalidate(keys.upcomingMatches(group.id));
      setActiveGroup(group);
      // Cancelled or started since the page loaded: load it again, to say so.
      if (spot === "closed") router.refresh();
      else if (playerId) router.replace(homeMatchPath(matchId));
      // Full: Home offers the waiting list once they've said who they are.
      else router.replace(whoAreYouPath(group.id, spot === "free" ? matchId : undefined));
    } catch (e) {
      const failure = inviteCodeFailure(e);
      setError(
        failure === "too-many-attempts" ? tInvites("tooManyAttempts") : failure === "unknown-code" ? t("noLongerValid") : t("joinFailed"),
      );
      setStatus("idle");
    }
  }

  useEffect(() => {
    // Waits for the account, whose name the new player gets.
    if (started.current || !signedIn || !user) return;
    started.current = true;
    if (takeJoinIntent(link)) void join();
    // join() is stable enough here: this runs once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, user]);

  async function handleJoin() {
    if (signedIn) return join();
    setStatus("signing-in");
    rememberJoinIntent(link, "plain");
    try {
      await signInWithGoogle(link);
    } catch {
      setError(t("signInFailed"));
      setStatus("idle");
    }
  }

  const { group, place, courtNumber, spotsLeft } = match;
  // The group's time, as on the card: a new friend plays where the group does.
  const startsAt = new Date(match.startsAt);
  const where = [place, courtNumber && card("court", { number: courtNumber })].filter(Boolean).join(" · ");
  const busy = status !== "idle";
  const label = {
    idle: spotsLeft > 0 ? upcoming("signUp") : t("button.idle"),
    joining: t("button.joining"),
    "signing-in": t("button.signingIn"),
  }[status];

  return (
    <main className="court-cover min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8 text-center">
        <div className="space-y-3">
          <Ball size={96} />
          <p className="text-sm text-muted-foreground text-balance break-words">{tMatch("invited", { group: group.name })}</p>
          <h1 className="text-3xl font-bold font-heading text-balance first-letter:uppercase">
            {format.dateTime(startsAt, { ...matchDay, timeZone: group.timezone })}
          </h1>
          <time
            dateTime={match.startsAt}
            className="inline-block rounded-full bg-sun px-4 py-1.5 font-mono text-xl font-semibold text-ink tabular-nums"
          >
            {format.dateTime(startsAt, { ...matchTime, timeZone: group.timezone })}
          </time>
          {where && <p className="break-words text-balance">{where}</p>}
          <p className="font-semibold">{spotsLeft > 0 ? upcoming("spotsLeft", { count: spotsLeft }) : upcoming("full")}</p>
        </div>

        <div className="space-y-3">
          <Button size="lg" className="w-full h-14 text-lg" onClick={() => void handleJoin()} disabled={busy} aria-busy={busy}>
            {label}
          </Button>
          <p className="text-xs text-muted-foreground text-balance">
            {tMatch(spotsLeft > 0 ? "spotIntro" : "fullIntro")} {!signedIn && t("googleAccount")}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

/** A member who opened their group's link: on to the match on Home. */
export function OpenGroupMatch({ groupId, matchId }: { groupId: string; matchId: string }) {
  const router = useRouter();
  const { setActiveGroupId } = useGroup();

  useEffect(() => {
    setActiveGroupId(groupId);
    router.replace(homeMatchPath(matchId));
    // Runs once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <LoadingFallback />;
}

type ClosedMatchProps = { state: Exclude<ScheduledMatchState, "open"> } & (
  | { /** The visitor is a member. */ groupId: string; group?: never; code?: never }
  | { groupId?: never; group: { name: string }; code: string }
);

/** A cancelled match, or one that already started: members go to the group, anyone else can still join it. */
export function ClosedMatch({ state, groupId, group, code }: ClosedMatchProps) {
  const t = useTranslations("join");
  const { setActiveGroupId } = useGroup();
  return (
    <main className="court-cover min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6 text-center">
        <Ball size={96} />
        <div className="space-y-2">
          <h1 className="text-2xl font-bold font-heading text-balance">{t(`match.${state}`)}</h1>
          {group && <p className="text-sm text-muted-foreground text-pretty break-words">{t("match.closedIntro", { group: group.name })}</p>}
        </div>
        <Link
          href={groupId ? "/" : invitePath(code!)}
          onClick={() => groupId && setActiveGroupId(groupId)}
          className={cn(buttonVariants({ size: "lg" }), "w-full")}
        >
          {groupId ? t("goToApp") : t("button.idle")}
        </Link>
      </div>
    </main>
  );
}
