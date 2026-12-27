"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDown } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Group } from "@padelaso/domain/types";
import { TabHeader } from "@/components/layout/page-header";
import { Ball } from "@/components/layout/ball";
import { MatchCard } from "@/components/match/match-card";
import { useAllMatchEvents, useCompetition, useGroupMembers, useMatches, usePlayers, useUpcomingMatches } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import { buildPlayerMap } from "@/lib/utils";
import { LoadingStatus } from "@/components/layout/loading-fallback";
import { HomeSeasonCard } from "@/components/season/home-season-card";
import { WeekStreakCard } from "@/components/match/week-streak-card";
import { UpcomingMatches } from "@/components/match/upcoming-matches";
import { InvitePrompt } from "./invite-prompt";
import { HomeStats } from "./home-stats";

/** `wrappedBanner`: the yearly Wrapped's banner (MAR-496), when the server decided to show it. */
export function HomePageContent({ wrappedBanner }: { wrappedBanner?: ReactNode }) {
  const { activeGroup } = useGroup();
  const [openedGroupId] = useState(activeGroup?.id);
  // Stays true on the way back to the first group, whose season may not have loaded yet.
  const [switched, setSwitched] = useState(false);
  if (!switched && activeGroup?.id !== openedGroupId) setSwitched(true);
  return (
    <HomeGroupContent
      key={activeGroup?.id}
      group={activeGroup}
      switched={switched}
      wrappedBanner={wrappedBanner}
    />
  );
}

/** `switched`: the group was picked on Home, so the server sent nothing for it. */
function HomeGroupContent({ group, switched, wrappedBanner }: { group: Group | null; switched: boolean; wrappedBanner?: ReactNode }) {
  const groupId = group?.id;
  const t = useTranslations("matches");
  const invite = useTranslations("groups.invite");
  const { matches, loaded: matchesLoaded } = useMatches(groupId);
  const { players, loaded: playersLoaded } = usePlayers(groupId);
  const { members, loaded: membersLoaded } = useGroupMembers(groupId);
  const { upcoming, failed: upcomingFailed } = useUpcomingMatches(groupId);
  const { competition, error: competitionError } = useCompetition(groupId);
  // The match cards' combos. Only a switch waits for them.
  const { loaded: eventsLoaded } = useAllMatchEvents(switched ? groupId : undefined);
  const playerMap = buildPlayerMap(players);
  // A match needs four players: until then the empty home asks to invite them.
  const needsPlayers = !!group && players.length < 4;

  // Everything that adds height, so nothing moves once Home is shown (MAR-813). The
  // season and the combos don't come with the page: opening Home shows it before them.
  const upcomingLoaded = !group || !!upcoming || upcomingFailed;
  const seasonLoaded = !group || !!competition || !!competitionError;
  if (!matchesLoaded || !playersLoaded || !membersLoaded || !upcomingLoaded || (switched && !(seasonLoaded && eventsLoaded))) {
    return <><TabHeader /><LoadingStatus /></>;
  }

  return (
    <div className="flex min-h-[calc(100dvh-6rem)] flex-col">
      <TabHeader
        summary={
          <>
            {t("home.summary", { matches: matches.length, players: players.length })}
            {groupId && <HomeStats groupId={groupId} matches={matches} players={players} competition={competition} />}
          </>
        }
      />
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-5">
        {wrappedBanner}

        {group && members.length === 1 && <InvitePrompt group={group} />}

        {group && <UpcomingMatches group={group} players={players} />}

        {matches.length === 0 && (
          <div className="mb-8 text-center text-muted-foreground">
            <Ball />
            <p className="mt-4">{t("home.empty")}</p>
            <Link href={needsPlayers ? `/groups/${group?.id}/invite` : "/matches/new"} prefetch={false}
              className="mt-4 inline-flex min-h-12 items-center rounded-xl border-[3px] border-ink bg-sun px-5 font-bold text-ink shadow-print">
              {needsPlayers ? invite("title") : t("home.createFirst")}
            </Link>
            {!needsPlayers && <p className="mx-auto mt-4 max-w-xs text-sm">{t("home.addAnywhere")}</p>}
          </div>
        )}

        <WeekStreakCard className="mb-8" matches={matches} timeZone={group?.timezone} />

        {competition && <HomeSeasonCard competition={competition} players={players} matches={matches} />}

        {matches.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <h2 className="text-2xl">{t("title")}</h2>
              <Link href="/matches" prefetch={false} className="py-3 text-xs font-semibold uppercase tracking-wide text-primary">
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
          <Link href="/matches/new" prefetch={false} className="mt-auto mb-[calc(env(safe-area-inset-bottom)-0.75rem)] flex flex-col self-center items-center gap-1 pt-10 font-bold text-ink">
            {t("home.addFirst")}
            <ArrowDown aria-hidden="true" className="size-7 motion-safe:animate-bounce" strokeWidth={3} />
          </Link>
        )}
      </div>
    </div>
  );
}
