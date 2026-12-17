"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Group } from "@padelaso/domain/types";
import { TabHeader } from "@/components/layout/page-header";
import { Ball } from "@/components/layout/ball";
import { MatchCard } from "@/components/match/match-card";
import { useCompetition, useMatches, usePlayers } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import { buildPlayerMap } from "@/lib/utils";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { HomeSeasonCard } from "@/components/season/home-season-card";
import { usePullToRefresh } from "./use-pull-to-refresh";
import { InvitePrompt } from "./invite-prompt";
import { HomeStats } from "./home-stats";

const REFRESH_MESSAGES = {
  pulling: "pulling",
  ready: "ready",
  refreshing: "refreshing",
  success: "refreshed",
  error: "refreshFailed",
} as const;

/** `wrappedBanner`: the yearly Wrapped's banner (MAR-496), when the server decided to show it. */
export function HomePageContent({ wrappedBanner }: { wrappedBanner?: ReactNode }) {
  const { activeGroup } = useGroup();
  return <HomeGroupContent key={activeGroup?.id} group={activeGroup} wrappedBanner={wrappedBanner} />;
}

function HomeGroupContent({ group, wrappedBanner }: { group: Group | null; wrappedBanner?: ReactNode }) {
  const groupId = group?.id;
  const t = useTranslations("matches");
  const invite = useTranslations("groups.invite");
  const { matches, loaded: matchesLoaded, refresh: refreshMatches } = useMatches(groupId);
  const { players, loaded: playersLoaded, refresh: refreshPlayers } = usePlayers(groupId);
  const { competition, refresh: refreshCompetition } = useCompetition(groupId);
  const { containerRef, indicatorRef, status, refresh, refreshing } = usePullToRefresh(
    async () => {
      const results = await Promise.allSettled([refreshMatches(), refreshPlayers(), refreshCompetition()]);
      if (results.some((result) => result.status === "rejected")) throw new Error("Refresh failed");
    },
    !!groupId && matchesLoaded && playersLoaded,
  );
  const playerMap = buildPlayerMap(players);
  // A match needs four players: until then the empty home asks to invite them.
  const needsPlayers = !!group && players.length < 4;
  const refreshMessage = status === "idle" ? "" : t(`home.${REFRESH_MESSAGES[status]}`);

  if (!matchesLoaded || !playersLoaded) {
    return <><TabHeader /><LoadingStatus /></>;
  }

  return (
    <div ref={containerRef} className="relative flex min-h-[calc(100dvh-6rem)] flex-col">
      <div
        ref={indicatorRef}
        aria-hidden="true"
        className="home-refresh-indicator pointer-events-none absolute top-0 inset-x-0 z-40 flex justify-center opacity-0"
      >
        <div className="flex h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-xs text-primary shadow-sm">
          <span className={refreshing ? "motion-safe:animate-spin" : undefined}>
            <Ball size={26} />
          </span>
          {refreshMessage}
        </div>
      </div>
      <p role="status" className={status === "error" ? "mb-3 text-sm text-destructive" : "sr-only"}>
        {refreshMessage}
      </p>
      <TabHeader
        summary={
          <>
            {t("home.summary", { matches: matches.length, players: players.length })}
            {groupId && <HomeStats groupId={groupId} matches={matches} players={players} competition={competition} />}
          </>
        }
        action={
          <button
            className="sr-only focus:not-sr-only focus:p-2"
            aria-label={t("home.refresh")}
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCw aria-hidden="true" />
          </button>
        }
      />
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-5">
        {wrappedBanner}

        {group && <InvitePrompt group={group} />}

        {matches.length === 0 && (
          <div className="mb-8 text-center text-muted-foreground">
            <Ball />
            <p className="mt-4">{t("home.empty")}</p>
            <Link href={needsPlayers ? `/groups/${group?.id}/invite` : "/matches/new"}
              className="mt-4 inline-flex min-h-12 items-center rounded-xl border-[3px] border-ink bg-sun px-5 font-bold text-ink shadow-print">
              {needsPlayers ? invite("title") : t("home.createFirst")}
            </Link>
            {!needsPlayers && <p className="mx-auto mt-4 max-w-xs text-sm">{t("home.addAnywhere")}</p>}
          </div>
        )}

        {competition && <HomeSeasonCard competition={competition} players={players} />}

        {matches.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-2xl">{t("title")}</h2>
              <Link href="/matches" className="py-3 text-xs font-semibold uppercase tracking-wide text-primary">
                {t("home.viewAll")}
              </Link>
            </div>
            <div className="space-y-4">
              {matches.slice(0, 10).map((match) => (
                <MatchCard key={match.id} match={match} playerMap={playerMap} />
              ))}
            </div>
          </div>
        )}

        {matches.length === 0 && !needsPlayers && (
          // The page's last line, pointing at the tab bar's + button straight below. The
          // shell's bottom padding leaves it just above the button; the margin keeps it there
          // when the tab bar grows by the safe area.
          <Link href="/matches/new" className="mt-auto mb-[calc(env(safe-area-inset-bottom)-0.75rem)] flex flex-col self-center items-center gap-1 pt-10 font-bold text-ink">
            {t("home.addFirst")}
            <ArrowDown aria-hidden="true" className="size-7 motion-safe:animate-bounce" strokeWidth={3} />
          </Link>
        )}
      </div>
    </div>
  );
}
