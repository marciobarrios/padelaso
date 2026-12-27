"use client";

import {
  getGroupElo,
  getGroupRatingsBefore,
  getGroupSeasonAwards,
  getGroupSeasonSnapshots,
  getGroupSeasonStandings,
  getGroupSeasons,
  getSeasonChallenges,
  listGroupMatchEvents,
  listPlayerMatchEvents,
  listPlayerMatches,
  listGroupMatchVotes,
  listMatches,
  listUpcomingMatches,
  type SeasonSnapshot,
  type StoredSeasonAward,
} from "@padelaso/data/queries";
import type { GroupElo, PreMatchRating } from "@padelaso/domain/elo";
import type { SeasonChallenge } from "@padelaso/domain/season-challenge";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import type { SeasonStandingsTable } from "@padelaso/domain/seasons";

import { useState } from "react";
import * as Sentry from "@sentry/nextjs";
import useSWR, { mutate, unstable_serialize, useSWRConfig } from "swr";
import { getBrowserClient } from "./supabase";
import {
  Player,
  Match,
  MatchEvent,
  MatchVote,
  MatchId,
  Group,
  GroupMember,
  GroupId,
  ScheduledMatch,
} from "@padelaso/domain/types";
import {
  mapPlayer,
  mapMatch,
  mapMatchEvent,
  mapGroup,
  mapMatchVote,
  mapGroupMember,
} from "./mappers";

const KEY_PREFIXES = {
  groups: "groups",
  groupMembers: "group-members",
  players: "players",
  matches: "matches",
  upcomingMatches: "upcoming-matches",
  match: "match",
  matchEvents: "match-events",
  matchVotes: "match-votes",
  allMatchEvents: "all-match-events",
  allMatchVotes: "all-match-votes",
  playerMatches: "player-matches",
  playerEvents: "player-events",
  groupElo: "group-elo",
  groupRatings: "group-ratings",
  groupRatingsBefore: "group-ratings-before",
  competition: "competition",
} as const;

type KeyName = keyof typeof KEY_PREFIXES;

const matchesPrefix =
  (name: KeyName) =>
  (key: unknown): boolean =>
    Array.isArray(key) && key[0] === KEY_PREFIXES[name];

export const keys = {
  groups: () => [KEY_PREFIXES.groups] as const,
  groupMembers: (groupId?: GroupId) =>
    [KEY_PREFIXES.groupMembers, groupId] as const,
  players: (groupId?: GroupId) => [KEY_PREFIXES.players, groupId] as const,
  matches: (groupId?: GroupId) => [KEY_PREFIXES.matches, groupId] as const,
  upcomingMatches: (groupId?: GroupId) => [KEY_PREFIXES.upcomingMatches, groupId] as const,
  match: (matchId: MatchId) => [KEY_PREFIXES.match, matchId] as const,
  matchEvents: (matchId: MatchId) =>
    [KEY_PREFIXES.matchEvents, matchId] as const,
  matchVotes: (matchId: MatchId) =>
    [KEY_PREFIXES.matchVotes, matchId] as const,
  allMatchEvents: (groupId?: GroupId) =>
    [KEY_PREFIXES.allMatchEvents, groupId] as const,
  allMatchVotes: (groupId?: GroupId) =>
    [KEY_PREFIXES.allMatchVotes, groupId] as const,
  playerMatches: (playerId: string) =>
    [KEY_PREFIXES.playerMatches, playerId] as const,
  playerEvents: (playerId: string) =>
    [KEY_PREFIXES.playerEvents, playerId] as const,
  groupElo: (groupId?: GroupId) => [KEY_PREFIXES.groupElo, groupId] as const,
  /** The current rating table alone. Revalidate it wherever groupElo is. */
  groupRatings: (groupId?: GroupId) => [KEY_PREFIXES.groupRatings, groupId] as const,
  /** Keyed by the cut-off too, so each one is read once and never reused for another. */
  groupRatingsBefore: (groupId: GroupId, before: string) =>
    [KEY_PREFIXES.groupRatingsBefore, groupId, before] as const,
  /**
   * Seasons and season standings. invalidate() revalidates it with the
   * group's matches: the database updates the projection in the same
   * transaction as the match write.
   */
  competition: (groupId?: GroupId) => [KEY_PREFIXES.competition, groupId] as const,
};

/** Predicates for `invalidate()` that match every key in a family. */
export const matchAll = {
  players: matchesPrefix("players"),
  matches: matchesPrefix("matches"),
  matchEvents: matchesPrefix("matchEvents"),
  matchVotes: matchesPrefix("matchVotes"),
  allMatchEvents: matchesPrefix("allMatchEvents"),
  allMatchVotes: matchesPrefix("allMatchVotes"),
  competition: matchesPrefix("competition"),
};

type SWRKey = readonly (string | undefined)[];

/**
 * Revalidate one or more SWR keys. Pass exact keys or a predicate function.
 * A group's Elo and season standings are replayed by the database on every
 * match change, so revalidating a group's matches also revalidates them.
 */
export async function invalidate(
  ...keyPatterns: (SWRKey | ((key: unknown) => boolean))[]
): Promise<void> {
  const projectionKeys = keyPatterns.flatMap((pattern) =>
    typeof pattern !== "function" && pattern[0] === KEY_PREFIXES.matches
      ? [keys.groupElo(pattern[1]), keys.groupRatings(pattern[1]), keys.competition(pattern[1])]
      : [],
  );
  await Promise.all(
    [...keyPatterns, ...projectionKeys].map((pattern) =>
      typeof pattern === "function"
        ? mutate(pattern, undefined, { revalidate: true })
        : mutate(pattern),
    ),
  );
}

function getSupabase() {
  return getBrowserClient();
}

/**
 * `initialData` is the list the server layout read for this page load, so the
 * mount fetch is skipped. An empty list still fetches: a failed server read
 * arrives as one.
 */
export function useGroups(initialData?: Group[]): {
  groups: Group[];
  loaded: boolean;
} {
  // Until the first fetch this list is what's on screen, so keep the one from
  // mount: a route refresh whose read failed would replace it with an empty one.
  const [serverGroups] = useState(initialData);
  const { data, isLoading } = useSWR(
    keys.groups(),
    async () => {
      const { data } = await getSupabase()
        .from("groups")
        .select("*")
        .order("created_at");
      return data?.map(mapGroup) ?? [];
    },
    {
      fallbackData: serverGroups,
      revalidateOnMount: serverGroups?.length ? false : undefined,
    }
  );

  return { groups: data ?? [], loaded: data !== undefined || !isLoading };
}

/**
 * Refetched on mount and on focus, so Home's invite prompt goes away when
 * someone joins while the inviter is in WhatsApp.
 */
export function useGroupMembers(groupId: GroupId | undefined): { members: GroupMember[]; loaded: boolean } {
  const { data, error, isLoading } = useSWR(
    groupId ? keys.groupMembers(groupId) : null,
    async () => {
      const { data, error } = await getSupabase()
        .from("group_members")
        .select("*")
        .eq("group_id", groupId!)
        .order("joined_at");
      if (error) throw error;
      return data?.map(mapGroupMember) ?? [];
    },
    { dedupingInterval: 0, revalidateOnMount: true, revalidateOnFocus: true },
  );

  // A failed read counts as loaded: SWR tries again without holding the screen back.
  return { members: data ?? [], loaded: data !== undefined || !!error || !isLoading };
}

export function usePlayers(
  groupId?: GroupId
): { players: Player[]; loaded: boolean } {
  const fetchPlayers = async () => {
    const { data, error } = await getSupabase()
      .from("players")
      .select("*")
      .eq("group_id", groupId!)
      .order("name");
    if (error) throw error;
    return data?.map(mapPlayer) ?? [];
  };
  const { data, isLoading } = useSWR(
    groupId ? keys.players(groupId) : null,
    fetchPlayers,
    // Keep a shared list for details and New Match after leaving the server page.
    { revalidateIfStale: true, dedupingInterval: 2_000 },
  );

  return { players: data ?? [], loaded: data !== undefined || !isLoading };
}

export function useMatches(
  groupId?: GroupId
): { matches: Match[]; loaded: boolean } {
  const fetchMatches = () => listMatches(getSupabase(), groupId!);
  const { data, isLoading } = useSWR(
    groupId ? keys.matches(groupId) : null,
    fetchMatches,
    {
      dedupingInterval: 2_000,
      revalidateOnMount: true,
    }
  );

  return { matches: data ?? [], loaded: data !== undefined || !isLoading };
}

/**
 * The group's scheduled matches still without a result; undefined until read.
 * `failed`: the last read didn't work, though an earlier one may have. SWR tries again.
 * Refetched on mount and on focus: people sign up while others look.
 */
export function useUpcomingMatches(groupId?: GroupId): { upcoming: ScheduledMatch[] | undefined; failed: boolean } {
  const { data, error } = useSWR(
    groupId ? keys.upcomingMatches(groupId) : null,
    () => listUpcomingMatches(getSupabase(), groupId!),
    {
      dedupingInterval: 2_000,
      revalidateOnMount: true,
      revalidateOnFocus: true,
      onError: (cause: unknown) => {
        Sentry.captureException(cause, { tags: { operation: "upcoming-matches" } });
      },
    },
  );
  return { upcoming: data, failed: !!error };
}

/**
 * Fetches every query a mounted component reads again, past any deduping
 * interval, keeping the shown data until the new data arrives. Rejects when one
 * of those fetches fails; a query nobody shows is left alone, along with any
 * error it kept from before.
 */
export function useRefreshScreen(): () => Promise<void> {
  const { cache, mutate } = useSWRConfig();
  return async () => {
    const before = new Map(Array.from(cache.keys(), (key) => [key, cache.get(key)?.error]));
    // Without data, mutate only revalidates, and only keys a hook still watches.
    await mutate(() => true);
    for (const key of cache.keys()) {
      const error = cache.get(key)?.error;
      if (error && error !== before.get(key)) throw error;
    }
  };
}

/**
 * The group's Elo ratings and rating history (stored projection). Refetched
 * on mount (deduped) and whenever the group's matches are invalidated.
 */
export function useGroupElo(groupId?: GroupId): { elo: GroupElo | undefined } {
  const { data } = useSWR(
    groupId ? keys.groupElo(groupId) : null,
    () => getGroupElo(getSupabase(), groupId!),
    { revalidateOnMount: true },
  );
  // Never show another group's ratings while a switch is loading.
  return { elo: data?.groupId === groupId ? data : undefined };
}

/** Later than any match, so the ratings before it are the current ones. */
const AFTER_EVERY_MATCH = "9999-12-31T00:00:00.000Z";

/**
 * The group's current rating table: the ratings useGroupElo gives, without the
 * history, which grows with every match. Refetched when useGroupElo is.
 */
export function useGroupRatings(groupId?: GroupId): { ratings: PreMatchRating[] | undefined } {
  const { data } = useSWR(
    groupId ? keys.groupRatings(groupId) : null,
    () => getGroupRatingsBefore(getSupabase(), groupId!, AFTER_EVERY_MATCH),
    // Never show another group's ratings while a switch is loading.
    { revalidateOnMount: true, keepPreviousData: false },
  );
  return { ratings: data };
}

/**
 * The group's rating table before `before` (ISO): each player's latest rating
 * and match count, without the rating history useGroupElo reads (MAR-266).
 */
export function useGroupRatingsBefore(groupId: GroupId | undefined, before: string): {
  ratings: PreMatchRating[] | undefined;
} {
  const { data } = useSWR(
    groupId ? keys.groupRatingsBefore(groupId, before) : null,
    () => getGroupRatingsBefore(getSupabase(), groupId!, before),
    // A later `before` keeps the last ratings on screen while it reads.
    { keepPreviousData: true },
  );
  return { ratings: data };
}

/**
 * Pass `groupId` to render straight away from the group's cached match list
 * (the same row the list showed) while the single-match fetch revalidates.
 */
export function useMatch(id: MatchId, groupId?: GroupId): {
  match: Match | undefined;
  loaded: boolean;
} {
  const { cache } = useSWRConfig();
  const listed = groupId
    ? (cache.get(unstable_serialize(keys.matches(groupId)))?.data as
        | Match[]
        | undefined)
    : undefined;
  const { data, isLoading } = useSWR(
    keys.match(id),
    async () => {
      const { data } = await getSupabase()
        .from("matches")
        .select("*")
        .eq("id", id)
        .single();
      return data ? mapMatch(data) : undefined;
    },
    { fallbackData: listed?.find((m) => m.id === id) },
  );

  return { match: data, loaded: data !== undefined || !isLoading };
}

export function useMatchEvents(matchId: MatchId): {
  events: MatchEvent[];
  loaded: boolean;
} {
  const { data, isLoading } = useSWR(keys.matchEvents(matchId), async () => {
    const { data } = await getSupabase()
      .from("match_events")
      .select("*")
      .eq("match_id", matchId);
    return data?.map(mapMatchEvent) ?? [];
  });

  return { events: data ?? [], loaded: data !== undefined || !isLoading };
}

export function useMatchVotes(matchId: MatchId): MatchVote[] {
  const { data } = useSWR(keys.matchVotes(matchId), async () => {
    const { data } = await getSupabase()
      .from("match_votes")
      .select("*")
      .eq("match_id", matchId);
    return data?.map(mapMatchVote) ?? [];
  });

  return data ?? [];
}

export function useAllMatchEvents(
  groupId?: GroupId
): { events: MatchEvent[]; loaded: boolean } {
  const { data, error, isLoading } = useSWR(
    groupId ? keys.allMatchEvents(groupId) : null,
    () => listGroupMatchEvents(getSupabase(), groupId!),
    { revalidateIfStale: true, dedupingInterval: 2_000 },
  );

  // A failed read counts as loaded, as in useGroupMembers.
  return { events: data ?? [], loaded: data !== undefined || !!error || !isLoading };
}

export function useAllMatchVotes(
  groupId?: GroupId
): { votes: MatchVote[]; loaded: boolean } {
  const { data, isLoading } = useSWR(
    groupId ? keys.allMatchVotes(groupId) : null,
    () => listGroupMatchVotes(getSupabase(), groupId!),
    { revalidateIfStale: true, dedupingInterval: 2_000 },
  );

  return { votes: data ?? [], loaded: data !== undefined || !isLoading };
}

/** Pass `groupId` to show the group's cached matches while the player's own load, as in useMatch. */
export function usePlayerMatches(
  playerId: string,
  groupId?: GroupId,
): { matches: Match[]; loaded: boolean } {
  const { cache } = useSWRConfig();
  const listed = groupId
    ? (cache.get(unstable_serialize(keys.matches(groupId)))?.data as Match[] | undefined)
    : undefined;
  const { data, isLoading } = useSWR(
    keys.playerMatches(playerId),
    () => listPlayerMatches(getSupabase(), playerId),
    { fallbackData: listed?.filter((m) => m.team1.includes(playerId) || m.team2.includes(playerId)) },
  );

  return { matches: data ?? [], loaded: data !== undefined || !isLoading };
}

/** Pass `groupId` to show the group's cached events while the player's own load, as in useMatch. */
export function usePlayerEvents(
  playerId: string,
  groupId?: GroupId,
): { events: MatchEvent[]; loaded: boolean } {
  const { cache } = useSWRConfig();
  const listed = groupId
    ? (cache.get(unstable_serialize(keys.allMatchEvents(groupId)))?.data as MatchEvent[] | undefined)
    : undefined;
  const { data, isLoading } = useSWR(
    keys.playerEvents(playerId),
    () => listPlayerMatchEvents(getSupabase(), playerId),
    { fallbackData: listed?.filter((e) => e.playerId === playerId) },
  );

  return { events: data ?? [], loaded: data !== undefined || !isLoading };
}

export interface Competition {
  groupId: GroupId;
  seasons: GroupSeasons;
  /** Quarters with at least one standing, oldest first. */
  standings: SeasonStandingsTable[];
  /** Each quarter's live awards (logros until it closes), oldest first. */
  awards: { season: string; awards: StoredSeasonAward[] }[];
  /** Every version of every closed season's snapshot, oldest first (MAR-240). */
  snapshots: SeasonSnapshot[];
  /** Each season's shared goal (MAR-778), oldest first; empty when they couldn't be read. */
  challenges: SeasonChallenge[];
}

/**
 * The group's seasons (brought up to date on read, so rollover shows on the
 * next load), the stored season standings and awards, and the closed seasons'
 * snapshots. Revalidated on mount and with the group's matches (see
 * invalidate). Keyed by group, so it never shows another group's data. Elo
 * comes from useGroupElo.
 */
export function useCompetition(groupId: GroupId | undefined): {
  competition: Competition | undefined;
  error: unknown;
  retry: () => void;
} {
  const fetchCompetition = async (): Promise<Competition> => {
    const client = getSupabase();
    const [[seasons, snapshots, [challenges, awards]], standings] = await Promise.all([
      // Reading the seasons snapshots any season that just closed, so the
      // snapshots are read after it.
      getGroupSeasons(client, groupId!).then(
        async (seasons) =>
          [
            seasons,
            ...(await Promise.all([
              getGroupSeasonSnapshots(client, groupId!),
              // Never worth failing the season for. The first read stores the
              // season's goal, which can grant its award, so the awards are read after it.
              getSeasonChallenges(client, seasons)
                .catch((error: unknown) => {
                  Sentry.captureException(error, { tags: { operation: "season-challenge" } });
                  return [];
                })
                .then(async (challenges) => [challenges, await getGroupSeasonAwards(client, groupId!)] as const),
            ])),
          ] as const,
      ),
      getGroupSeasonStandings(client, groupId!),
    ]);
    return { groupId: groupId!, seasons, standings, awards, snapshots, challenges };
  };
  const { data, error, mutate } = useSWR(
    groupId ? keys.competition(groupId) : null,
    fetchCompetition,
    // Fetch again on each page that shows it (the hydrator turns this off):
    // an admin may have switched seasons on or off, or a match moved the table.
    { revalidateOnFocus: false, revalidateIfStale: true },
  );
  return {
    competition: data,
    error,
    retry: () => void mutate(),
  };
}
