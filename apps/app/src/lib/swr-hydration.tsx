"use client";

import { SWRConfig, unstable_serialize } from "swr";
import type { Competition } from "./competition";
import { keys } from "./supabase-hooks";
import type { GroupId, GroupMember, Match, MatchEvent, MatchVote, Player, ScheduledMatch } from "@padelaso/domain/types";

interface GroupDataHydratorProps {
  groupId: GroupId;
  matches?: Match[];
  upcoming?: ScheduledMatch[];
  players?: Player[];
  members?: GroupMember[];
  events?: MatchEvent[];
  votes?: MatchVote[];
  competition?: Competition;
  children: React.ReactNode;
}

// Hydrates SSR-prefetched group data into the SWR cache under the exact
// group-scoped keys, so the fallback only applies for the prefetched group.
// After a client-side group switch the new key has no fallback and SWR
// fetches fresh — avoiding a flash of the previous group's data.
export function GroupDataHydrator({
  groupId,
  matches,
  upcoming,
  players,
  members,
  events,
  votes,
  competition,
  children,
}: GroupDataHydratorProps) {
  const fallback: Record<string, unknown> = {};
  if (matches !== undefined)
    fallback[unstable_serialize(keys.matches(groupId))] = matches;
  if (upcoming !== undefined)
    fallback[unstable_serialize(keys.upcomingMatches(groupId))] = upcoming;
  if (players !== undefined)
    fallback[unstable_serialize(keys.players(groupId))] = players;
  if (members !== undefined)
    fallback[unstable_serialize(keys.groupMembers(groupId))] = members;
  if (events !== undefined)
    fallback[unstable_serialize(keys.allMatchEvents(groupId))] = events;
  if (votes !== undefined)
    fallback[unstable_serialize(keys.allMatchVotes(groupId))] = votes;
  if (competition !== undefined)
    fallback[unstable_serialize(keys.competition(groupId))] = competition;
  return (
    <SWRConfig
      value={{
        fallback,
        revalidateOnFocus: false,
        revalidateIfStale: false,
        revalidateOnReconnect: false,
        dedupingInterval: 60_000,
      }}
    >
      {children}
    </SWRConfig>
  );
}
