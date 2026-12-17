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
  const refreshMessage = status === "idle" ? "" : t(`home.${REFRESH_MESSAGES[status]}`);

  if (!matchesLoaded || !playersLoaded) {
    return <><TabHeader /><LoadingStatus /></>;
  }

  return (
    <div ref={containerRef} className="relative min-h-[calc(100dvh-6rem)]">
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
      <div className="mx-auto max-w-lg px-4 pt-5">
        {wrappedBanner}

        {group && <InvitePrompt group={group} />}

        {competition && <HomeSeasonCard competition={competition} players={players} />}

        {matches.length > 0 ? (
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
        ) : (
          <div className="text-center py-16 text-muted-foreground">
            <Ball />
            <p className="mt-4">{t("home.empty")}</p>
            {players.length < 4 && group ? (
              <Link href={`/groups/${group.id}/invite`}
                className="mt-4 inline-flex min-h-12 items-center rounded-xl border-[3px] border-ink bg-sun px-5 font-bold text-ink shadow-print">
                {invite("title")}
              </Link>
            ) : (
              // Points at the tab bar's + button, which sits straight below in the middle.
              <Link href="/matches/new" className="mt-6 inline-flex flex-col items-center gap-3 text-lg font-bold text-ink">
                {t("home.addFirst")}
                <ArrowDown aria-hidden="true" className="size-8 motion-safe:animate-bounce" strokeWidth={3} />
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
