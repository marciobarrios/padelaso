"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Group } from "@padelaso/domain/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { MatchCard } from "@/components/match/match-card";
import { useCompetition, useMatches, usePlayers } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import { buildPlayerMap, cn } from "@/lib/utils";
import { HomePageSkeleton } from "@/components/layout/skeletons";
import { HomeSeasonCard } from "@/components/season/home-season-card";
import { usePullToRefresh } from "./use-pull-to-refresh";
import { InvitePrompt } from "./invite-prompt";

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
    return <HomePageSkeleton />;
  }

  return (
    <div ref={containerRef} className="relative max-w-lg mx-auto min-h-[calc(100dvh-7rem)] px-4 pt-6">
      <div
        ref={indicatorRef}
        aria-hidden="true"
        className="home-refresh-indicator pointer-events-none absolute top-0 inset-x-0 z-10 flex justify-center opacity-0"
      >
        <div className="flex h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-xs text-primary shadow-sm">
          <RefreshCw className={refreshing ? "size-4 motion-safe:animate-spin" : "size-4"} />
          {refreshMessage}
        </div>
      </div>
      <p role="status" className={status === "error" ? "mb-3 text-sm text-destructive" : "sr-only"}>
        {refreshMessage}
      </p>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold font-heading">Padelaso</h1>
          <p className="text-sm text-muted-foreground">
            {t("home.summary", { matches: matches.length, players: players.length })}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-label={t("home.refresh")}
          aria-busy={refreshing}
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          <RefreshCw aria-hidden="true" className={refreshing ? "size-5 motion-safe:animate-spin" : "size-5"} />
        </Button>
      </div>

      {wrappedBanner}

      {group && <InvitePrompt group={group} />}

      <Link
        href="/matches/new"
        className={cn(buttonVariants({ size: "lg" }), "w-full text-lg h-14 mb-8")}
      >
        <Plus className="size-5 mr-2" />
        {t("newMatch")}
      </Link>

      {competition && <HomeSeasonCard competition={competition} players={players} />}

      {matches.length > 0 ? (
        <div>
          <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-3">
            {t("title")}
          </h2>
          <div className="space-y-6">
            {matches.slice(0, 10).map((match) => (
              <MatchCard key={match.id} match={match} playerMap={playerMap} />
            ))}
          </div>
        </div>
      ) : (
        <div className="text-center py-16 text-muted-foreground">
          <p className="text-4xl mb-4">🎾</p>
          <p>{t("home.empty")}</p>
          <p className="text-sm">{t("home.createFirst")}</p>
        </div>
      )}
    </div>
  );
}
