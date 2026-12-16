"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useFormatter, useTranslations } from "next-intl";
import { Loader2, Plus, Minus, Trash2, Check, RefreshCw, Square, Pin, Watch } from "lucide-react";
import { MobileShell } from "@/components/layout/mobile-shell";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { PageHeader } from "@/components/layout/page-header";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { Card, CardContent } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/components/auth/auth-provider";
import { useMatch, usePlayers, useAllMatchEvents, invalidate, keys } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import {
  createScoreToken,
  rotateScoreToken,
  revokeScoreToken,
  repointScoreToken,
  fetchUserScoreToken,
  incrementMatchScore,
  addMatchEvent,
  finishMatch,
} from "@/lib/supabase-mutations";
import { buildPlayerMap, cn } from "@/lib/utils";
import { matchDay } from "@/i18n/config";
import { getBrowserClient } from "@/lib/supabase";
import { EVENT_CONFIGS } from "@padelaso/domain/events";
import { MAX_SET_SCORE } from "@padelaso/domain/matches";
import { MatchSet, MatchEventType, ScoreToken } from "@padelaso/domain/types";
import { ShortcutSetupInstructions } from "./shortcut-instructions";
import { MatchGroupMismatch } from "@/components/match/match-group-mismatch";
import { richText } from "@/i18n/rich-text";
import { useMessage } from "@/i18n/message";

export function ScorekeeperContent({
  matchId,
  pinned,
}: {
  matchId: string;
  pinned: boolean;
}) {
  const { match, loaded: matchLoaded } = useMatch(matchId);
  const { activeGroup } = useGroup();
  const t = useTranslations("scorekeeper");
  const tMatches = useTranslations("matches");

  if (!matchLoaded) {
    return (
      <MobileShell>
        <PageHeader title={t("title")} back />
        <LoadingStatus />
      </MobileShell>
    );
  }
  if (!match) {
    return (
      <MobileShell>
        <PageHeader title={t("title")} back />
        <p className="text-center py-12 text-muted-foreground">
          {tMatches("notFound")}
        </p>
      </MobileShell>
    );
  }

  if (activeGroup && match.groupId !== activeGroup.id) {
    return <MatchGroupMismatch groupId={match.groupId} title={t("title")} />;
  }

  if (pinned) {
    return <PinnedScorer matchId={matchId} />;
  }
  return <SetupView matchId={matchId} />;
}

// ============================================================
// Setup view: generate token + show Shortcut instructions
// ============================================================

function SetupView({ matchId }: { matchId: string }) {
  const { user } = useAuth();
  const format = useFormatter();
  const t = useTranslations("scorekeeper");
  const userId = user?.id;
  const { match } = useMatch(matchId);
  const { activeGroup } = useGroup();
  const { players } = usePlayers(activeGroup?.id);
  const [token, setToken] = useState<ScoreToken | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let ignore = false;
    fetchUserScoreToken(userId)
      .then((t) => {
        if (!ignore) setToken(t);
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [userId]);

  async function createToken() {
    if (!userId) return;
    setBusy(true);
    try {
      const t = await createScoreToken(userId, matchId);
      setToken(t);
    } finally {
      setBusy(false);
    }
  }

  async function rotate() {
    if (!userId) return;
    if (!window.confirm(t("confirmRotate"))) return;
    setBusy(true);
    try {
      const t = await rotateScoreToken(userId);
      setToken(t);
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!userId) return;
    if (!window.confirm(t("confirmRevoke"))) return;
    setBusy(true);
    try {
      await revokeScoreToken(userId);
      setToken(null);
    } finally {
      setBusy(false);
    }
  }

  async function pointAtThisMatch() {
    if (!userId) return;
    setBusy(true);
    try {
      const t = await repointScoreToken(userId, matchId);
      if (t) setToken(t);
    } finally {
      setBusy(false);
    }
  }

  async function finishLiveMatch() {
    if (!userId) return;
    setBusy(true);
    try {
      // Also stops this user's token from pointing at the match.
      await finishMatch(matchId);
      posthog.capture("match_finished", { match_id: matchId, group_id: activeGroup?.id, source: "scorekeeper" });
      invalidate(keys.match(matchId));
      if (activeGroup?.id) invalidate(keys.matches(activeGroup.id));
      setToken((t) => (t?.currentMatchId === matchId ? { ...t, currentMatchId: null } : t));
    } finally {
      setBusy(false);
    }
  }

  const playerMap = useMemo(() => buildPlayerMap(players), [players]);
  const matchLabel = useMemo(() => {
    if (!match) return "";
    const join = (ids: string[]) =>
      ids.map((id) => playerMap.get(id)?.name ?? "?").join("·");
    return t("teams", { team1: join(match.team1), team2: join(match.team2) });
  }, [match, playerMap, t]);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const scoreUrl = token ? `${origin}/api/score?token=${token.token}` : "";
  const eventsUrl = token ? `${origin}/api/events?token=${token.token}` : "";
  const optionsUrl = token
    ? `${origin}/api/shortcut/options?token=${token.token}`
    : "";

  const tokenStatus: TokenStatus | null = !token
    ? null
    : token.currentMatchId === matchId
      ? "here"
      : token.currentMatchId
        ? "elsewhere"
        : "none";

  return (
    <MobileShell>
      <PageHeader title={t("title")} backHref={`/matches/${matchId}`} intro={t("intro")} />
      <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
        {match && (
          <Card>
            <CardContent className="p-4">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-court dark:text-primary">
                {t("thisMatch")}
              </p>
              <p className="mt-1.5 text-[17px] font-extrabold leading-snug">{matchLabel}</p>
              <p className="font-mono text-[13px] text-muted-foreground">
                {format.dateTime(new Date(match.date), matchDay)}
              </p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-4 space-y-3.5">
            <SectionHeading icon={Pin} tile="bg-sun -rotate-4">{t("pinned.title")}</SectionHeading>
            <p className="text-[15px] text-muted-foreground">
              {t("pinned.description")}
            </p>
            <Link
              href={`/matches/${matchId}/scorekeeper?pinned=1`}
              className={cn(buttonVariants(), "w-full")}
            >
              {t("pinned.open")}
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-3.5 text-sm">
            <SectionHeading icon={Watch} tile="bg-[#b9c8ff] rotate-4">{t("watch.title")}</SectionHeading>
            <p className="text-[15px] text-muted-foreground">
              {t("watch.description")}
            </p>

            {loading ? (
              <Button disabled className="w-full">
                <Loader2 className="size-4 animate-spin mr-2" /> {t("loading")}
              </Button>
            ) : !token ? (
              <Button onClick={createToken} disabled={busy} className="min-h-11 w-full">
                {busy ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
                {t("createToken")}
              </Button>
            ) : (
              <div className="space-y-5">
                {tokenStatus && <TokenStatusBanner status={tokenStatus} />}

                {tokenStatus !== "here" && (
                  <Button
                    variant="outline"
                    onClick={pointAtThisMatch}
                    disabled={busy}
                    className="min-h-11 w-full"
                  >
                    {t("pointHere")}
                  </Button>
                )}

                <ShortcutSetupInstructions
                  token={token.token}
                  scoreUrl={scoreUrl}
                  eventsUrl={eventsUrl}
                  optionsUrl={optionsUrl}
                />

                {tokenStatus === "here" && (
                  <Button
                    variant="outline"
                    onClick={finishLiveMatch}
                    disabled={busy}
                    className="min-h-11 w-full"
                  >
                    <Square className="size-3.5 mr-1.5" />
                    {t("finishLive")}
                  </Button>
                )}

                <details className="border-t-2 border-border">
                  <summary className="disclosure">
                    {t("manageToken")}
                  </summary>
                  <div className="space-y-3 pt-1">
                    <p className="text-xs text-foreground/80">
                      {token.lastUsedAt
                        ? t("tokenLastUsed", {
                            date: format.dateTime(new Date(token.lastUsedAt), { dateStyle: "short", timeStyle: "short" }),
                          })
                        : t("tokenUnused")}
                    </p>
                    <p className="text-xs text-foreground/80">
                      {t("tokenHelp")}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={rotate}
                        disabled={busy}
                        className="min-h-11"
                      >
                        <RefreshCw aria-hidden="true" /> {t("rotate")}
                      </Button>
                      <Button
                        variant="destructive"
                        onClick={revoke}
                        disabled={busy}
                        className="min-h-11"
                      >
                        <Trash2 aria-hidden="true" /> {t("revoke")}
                      </Button>
                    </div>
                  </div>
                </details>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </MobileShell>
  );
}

function SectionHeading({
  icon: Icon,
  tile,
  children,
}: {
  icon: typeof Pin;
  tile: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl text-ink", tile)}>
        <Icon className="size-[22px]" strokeWidth={2.4} />
      </span>
      <h2 className="font-heading text-2xl font-extrabold leading-none tracking-tight">{children}</h2>
    </div>
  );
}

type TokenStatus = "here" | "elsewhere" | "none";

const TOKEN_BANNER_CLASSES: Record<TokenStatus, string> = {
  here:
    "flex items-center gap-2 rounded-[14px] bg-[#c9f5e2] px-3 py-2.5 text-[13px] font-semibold text-ink dark:bg-[#1d5c56] dark:text-[#c9f5e2]",
  elsewhere:
    "rounded-[14px] border-[2.5px] border-dashed border-amber-600/70 px-3 py-2.5 text-[13px] text-amber-800 dark:border-amber-300/70 dark:text-amber-200 [&_em]:text-foreground",
  none: "rounded-[14px] border-[2.5px] border-dashed border-muted-foreground/70 px-3 py-2.5 text-[13px] text-muted-foreground [&_em]:text-foreground",
};

function TokenStatusBanner({ status }: { status: TokenStatus }) {
  const t = useTranslations("scorekeeper.status");
  return (
    <div className={TOKEN_BANNER_CLASSES[status]}>
      {status === "here" ? (
        <>
          <Check className="size-3.5 shrink-0" />
          {t("here")}
        </>
      ) : (
        t.rich(status, richText)
      )}
    </div>
  );
}

// ============================================================
// Pinned scorer: big buttons, wake lock, live state
// ============================================================

function PinnedScorer({ matchId }: { matchId: string }) {
  const router = useRouter();
  const t = useTranslations("scorekeeper.scorer");
  const { match } = useMatch(matchId);
  const { activeGroup } = useGroup();
  const { players } = usePlayers(activeGroup?.id);
  const [busy, setBusy] = useState(false);
  // Optimistic override: seeded from RPC responses so the UI reflects the
  // new score immediately. Cleared whenever the fetched match.sets changes,
  // so the server stays source of truth after Realtime/refresh round-trips.
  const [optimisticSets, setOptimisticSets] = useState<MatchSet[] | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // Wake Lock: auto-released whenever the document hides (tab switch,
  // incoming call, screen off). Re-request on visibilitychange so the
  // screen stays on across interruptions.
  useEffect(() => {
    async function acquire() {
      try {
        if (
          "wakeLock" in navigator &&
          document.visibilityState === "visible" &&
          !wakeLockRef.current
        ) {
          const lock = await navigator.wakeLock.request("screen");
          wakeLockRef.current = lock;
          lock.addEventListener("release", () => {
            if (wakeLockRef.current === lock) wakeLockRef.current = null;
          });
        }
      } catch {
        // Non-critical; OS / browser may deny under low battery etc.
      }
    }
    acquire();
    const onVisibility = () => {
      if (document.visibilityState === "visible") acquire();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, []);

  // Realtime: score can change from another device (Siri Shortcut, another
  // tab). Subscribe to UPDATE on this match row so the pinned view stays
  // in sync without manual refresh.
  useEffect(() => {
    const client = getBrowserClient();
    let channel: ReturnType<typeof client.channel> | null = null;

    function open() {
      if (channel) return;
      channel = client
        .channel(`pinned:${matchId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "matches",
            filter: `id=eq.${matchId}`,
          },
          () => invalidate(keys.match(matchId))
        )
        .subscribe((status, err) => {
          if (status !== "CHANNEL_ERROR" && status !== "TIMED_OUT") return;
          console.warn("[pinned realtime]", status, err);
          Sentry.captureException(err ?? new Error("Realtime subscription failed"), {
            tags: { operation: "pinned-realtime", status },
          });
        });
    }
    function close() {
      if (!channel) return;
      channel.unsubscribe();
      channel = null;
    }

    open();
    // iOS Safari suspends websockets when the page is backgrounded (Siri
    // activation, screen lock). Tear down + reopen on visible so a dead
    // socket gets replaced; invalidate makes the data current immediately.
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      close();
      open();
      invalidate(keys.match(matchId));
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      close();
    };
  }, [matchId]);

  // Reconcile optimistic state back to the server's view whenever the
  // fetched match changes.
  useEffect(() => {
    if (match?.sets) setOptimisticSets(null);
  }, [match?.sets]);

  const playerMap = buildPlayerMap(players);

  if (!match) return null;

  const effectiveSets: MatchSet[] =
    optimisticSets ??
    (match.sets.length ? match.sets : [{ team1Score: 0, team2Score: 0 }]);
  const currentSet = effectiveSets[effectiveSets.length - 1];

  async function adjust(team: 1 | 2, delta: number) {
    if (!match || busy) return;
    setBusy(true);
    try {
      const updated = await incrementMatchScore(match.id, team, delta);
      setOptimisticSets(updated);
      invalidate(keys.match(matchId));
    } finally {
      setBusy(false);
    }
  }

  async function addSet() {
    if (!match || busy) return;
    setBusy(true);
    try {
      // Append an empty set by passing newSet=true with a no-op delta.
      const updated = await incrementMatchScore(match.id, 1, 0, true);
      setOptimisticSets(updated);
      invalidate(keys.match(matchId));
    } finally {
      setBusy(false);
    }
  }

  const team1Players = match.team1.map((id) => playerMap.get(id));
  const team2Players = match.team2.map((id) => playerMap.get(id));

  return (
    <div className="fixed inset-0 bg-background flex flex-col select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <span className="text-xs text-muted-foreground font-medium">
          {t("set", { number: effectiveSets.length })}
        </span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={addSet} disabled={busy}>
            {t("addSet")}
          </Button>
          <Button
            size="sm"
            onClick={() => router.replace(`/matches/${matchId}`)}
          >
            {t("done")}
          </Button>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-2 gap-2 p-2">
        <TeamPanel
          color="blue"
          players={team1Players.filter(Boolean).map((p) => ({
            emoji: p!.emoji,
            name: p!.name,
          }))}
          score={currentSet.team1Score}
          busy={busy}
          onIncrement={() => adjust(1, 1)}
          onDecrement={() => adjust(1, -1)}
        />
        <TeamPanel
          color="rose"
          players={team2Players.filter(Boolean).map((p) => ({
            emoji: p!.emoji,
            name: p!.name,
          }))}
          score={currentSet.team2Score}
          busy={busy}
          onIncrement={() => adjust(2, 1)}
          onDecrement={() => adjust(2, -1)}
        />
      </div>

      <div className="border-t border-border px-4 py-2 flex items-center justify-center gap-3 text-sm text-muted-foreground tabular-nums">
        {effectiveSets.map((s, i) => (
          <span key={i}>
            {s.team1Score}-{s.team2Score}
          </span>
        ))}
      </div>

      <QuickEventRow matchId={matchId} />
    </div>
  );
}

function TeamPanel({
  color,
  players,
  score,
  busy,
  onIncrement,
  onDecrement,
}: {
  color: "blue" | "rose";
  players: { emoji: string; name: string }[];
  score: number;
  busy: boolean;
  onIncrement: () => void;
  onDecrement: () => void;
}) {
  const t = useTranslations("scorekeeper.scorer");
  const tint =
    color === "blue"
      ? "bg-court text-white"
      : "bg-pink text-ink";

  return (
    <div className={`relative min-w-0 flex flex-col rounded-xl border-[3px] border-line ${tint}`}>
      <div className="flex items-center gap-1.5 p-3 text-sm font-medium">
        {players.map((p, i) => (
          <PlayerAvatar key={i} emoji={p.emoji} name={p.name} size="sm" />
        ))}
        <span className="truncate">
          {players.map((p) => p.name).join(" · ")}
        </span>
      </div>
      <button
        onClick={onIncrement}
        disabled={busy || score >= MAX_SET_SCORE}
        className="flex-1 flex items-center justify-center text-[clamp(4rem,19vw,12rem)] leading-none font-heading font-black tabular-nums active:scale-95 transition-transform disabled:opacity-50"
        aria-label={t("addPoint")}
      >
        {score}
      </button>
      <div className="flex items-center justify-end gap-1 p-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-11 border-2 border-ink bg-white text-ink"
          onClick={onDecrement}
          disabled={busy || score === 0}
          aria-label={t("removePoint")}
        >
          <Minus className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 border-2 border-ink bg-white text-ink"
          onClick={onIncrement}
          disabled={busy || score >= MAX_SET_SCORE}
          aria-label={t("addPoint")}
        >
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}

// ============================================================
// Quick events row at the bottom of pinned mode
// ============================================================

function QuickEventRow({ matchId }: { matchId: string }) {
  const m = useMessage();
  const { user } = useAuth();
  const t = useTranslations("matches");
  const { match } = useMatch(matchId);
  const { activeGroup } = useGroup();
  const { players } = usePlayers(activeGroup?.id);
  const { events: groupEvents } = useAllMatchEvents(activeGroup?.id);
  const [selecting, setSelecting] = useState<MatchEventType | null>(null);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const lastAddedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (lastAddedTimerRef.current) clearTimeout(lastAddedTimerRef.current);
  }, []);

  // All events, sorted by global usage in this group. Never-used events
  // keep their original config order as a stable tie-breaker, so the row
  // stays predictable until real data accumulates.
  const sortedEvents = useMemo(() => {
    const count = new Map<MatchEventType, number>();
    for (const e of groupEvents) {
      count.set(e.type, (count.get(e.type) ?? 0) + 1);
    }
    return EVENT_CONFIGS.map((config, i) => ({
      ...config,
      count: count.get(config.type) ?? 0,
      originalIndex: i,
    })).sort((a, b) =>
      b.count !== a.count ? b.count - a.count : a.originalIndex - b.originalIndex
    );
  }, [groupEvents]);

  const matchPlayers = useMemo(() => {
    if (!match) return [];
    const map = buildPlayerMap(players);
    return [...match.team1, ...match.team2]
      .map((id) => map.get(id))
      .filter(Boolean) as typeof players;
  }, [match, players]);

  async function handleSelect(type: MatchEventType, playerId: string) {
    if (!user) return;
    await addMatchEvent(matchId, playerId, type, user.id);
    invalidate(keys.matchEvents(matchId));
    if (activeGroup?.id) invalidate(keys.allMatchEvents(activeGroup.id));
    setLastAdded(type);
    setSelecting(null);
    if (lastAddedTimerRef.current) clearTimeout(lastAddedTimerRef.current);
    lastAddedTimerRef.current = setTimeout(() => setLastAdded(null), 1200);
  }

  return (
    <div className="border-t border-border p-2">
      {selecting ? (
        // Bordered, not shadowed: a scrolling row clips shadows. py-1 keeps borders and focus rings whole.
        <div className="flex items-center gap-2 overflow-x-auto py-1">
          <span className="text-xs text-muted-foreground px-1">{t("who")}</span>
          {matchPlayers.map((p) => (
            <Button
              key={p.id}
              variant="outline"
              size="sm"
              className="shrink-0 shadow-none"
              onClick={() => handleSelect(selecting, p.id)}
            >
              <span className="mr-1">{p.emoji}</span> {p.name}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelecting(null)}
          >
            ✕
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 overflow-x-auto py-1">
          {sortedEvents.map((e) => (
            <Button
              key={e.type}
              variant={lastAdded === e.type ? "default" : "outline"}
              size="sm"
              onClick={() => setSelecting(e.type)}
              className="shrink-0 shadow-none"
            >
              <span className="mr-1 text-lg leading-none">{e.emoji}</span>
              <span className="text-xs whitespace-nowrap">{m(e.label)}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
