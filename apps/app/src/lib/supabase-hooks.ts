"use client";

import {
  getGroupElo,
  getGroupRatingsBefore,
  getGroupSeasonAwards,
  getGroupSeasonSnapshots,
  getGroupSeasonStandings,
  getGroupSeasons,
  listMatches,
  type SeasonSnapshot,
  type StoredSeasonAward,
} from "@padelaso/data/queries";
import type { GroupElo, PlayerRating } from "@padelaso/domain/elo";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import type { SeasonStandingsTable } from "@padelaso/domain/seasons";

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
} from "@padelaso/domain/types";
import {
  mapPlayer,
  mapMatch,
  mapMatchEvent,
  mapGroup,
  mapMatchVote,
  mapGroupMember,
} from "./mappers";
import {
  MATCH_EVENTS_GROUP_SELECT,
  MATCH_VOTES_GROUP_SELECT,
} from "./supabase-selects";

const KEY_PREFIXES = {
  groups: "groups",
  groupMembers: "group-members",
  players: "players",
  matches: "matches",
  match: "match",
  matchEvents: "match-events",
  matchVotes: "match-votes",
  allMatchEvents: "all-match-events",
  allMatchVotes: "all-match-votes",
  playerMatches: "player-matches",
  playerEvents: "player-events",
  groupElo: "group-elo",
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
      ? [keys.groupElo(pattern[1]), keys.competition(pattern[1])]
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

export function useGroups(initialData?: Group[]): {
  groups: Group[];
  loaded: boolean;
} {
  const { data, isLoading } = useSWR(
    keys.groups(),
    async () => {
      const { data } = await getSupabase()
        .from("groups")
        .select("*")
        .order("created_at");
      return data?.map(mapGroup) ?? [];
    },
    { fallbackData: initialData }
  );

  return { groups: data ?? [], loaded: !isLoading };
}

/**
 * Refetched on mount and on focus, so Home's invite prompt goes away when
 * someone joins while the inviter is in WhatsApp.
 */
export function useGroupMembers(groupId: GroupId | undefined): GroupMember[] {
  const { data } = useSWR(
    groupId ? keys.groupMembers(groupId) : null,
    async () => {
      const { data } = await getSupabase()
        .from("group_members")
        .select("*")
        .eq("group_id", groupId!)
        .order("joined_at");
      return data?.map(mapGroupMember) ?? [];
    },
    { dedupingInterval: 0, revalidateOnMount: true, revalidateOnFocus: true },
  );

  return data ?? [];
}

export function usePlayers(
  groupId?: GroupId
): { players: Player[]; loaded: boolean; refresh: () => Promise<unknown> } {
  const fetchPlayers = async () => {
    const { data, error } = await getSupabase()
      .from("players")
      .select("*")
      .eq("group_id", groupId!)
      .order("name");
    if (error) throw error;
    return data?.map(mapPlayer) ?? [];
  };
  const { data, isLoading, mutate } = useSWR(
    groupId ? keys.players(groupId) : null,
    fetchPlayers
  );

  return {
    players: data ?? [], loaded: !isLoading,
    refresh: () => groupId ? mutate(fetchPlayers(), { revalidate: false }) : Promise.resolve(),
  };
}

export function useMatches(
  groupId?: GroupId
): { matches: Match[]; loaded: boolean; refresh: () => Promise<unknown> } {
  const fetchMatches = () => listMatches(getSupabase(), groupId!);
  const { data, isLoading, mutate } = useSWR(
    groupId ? keys.matches(groupId) : null,
    fetchMatches,
    {
      dedupingInterval: 0,
      revalidateOnMount: true,
    }
  );

  return {
    matches: data ?? [], loaded: !isLoading,
    refresh: () => groupId ? mutate(fetchMatches(), { revalidate: false }) : Promise.resolve(),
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

/**
 * The group's rating table before `before` (ISO): each player's latest rating
 * and match count, without the rating history useGroupElo reads (MAR-266).
 */
export function useGroupRatingsBefore(groupId: GroupId | undefined, before: string): {
  ratings: PlayerRating[] | undefined;
} {
  const { data } = useSWR(
    groupId ? keys.groupRatingsBefore(groupId, before) : null,
    () => getGroupRatingsBefore(getSupabase(), groupId!, before),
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

  return { match: data, loaded: !isLoading };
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

  return { events: data ?? [], loaded: !isLoading };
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
  const { data, isLoading } = useSWR(
    groupId ? keys.allMatchEvents(groupId) : null,
    async () => {
      const { data } = await getSupabase()
        .from("match_events")
        .select(MATCH_EVENTS_GROUP_SELECT)
        .eq("matches.group_id", groupId!);
      return data?.map(mapMatchEvent) ?? [];
    }
  );

  return { events: data ?? [], loaded: !isLoading };
}

export function useAllMatchVotes(
  groupId?: GroupId
): { votes: MatchVote[]; loaded: boolean } {
  const { data, isLoading } = useSWR(
    groupId ? keys.allMatchVotes(groupId) : null,
    async () => {
      const { data } = await getSupabase()
        .from("match_votes")
        .select(MATCH_VOTES_GROUP_SELECT)
        .eq("matches.group_id", groupId!);
      return data?.map(mapMatchVote) ?? [];
    }
  );

  return { votes: data ?? [], loaded: !isLoading };
}

export function usePlayerMatches(
  playerId: string
): { matches: Match[]; loaded: boolean } {
  const { data, isLoading } = useSWR(keys.playerMatches(playerId), async () => {
    const { data } = await getSupabase()
      .from("matches")
      .select("*")
      .or(`team1.cs.{${playerId}},team2.cs.{${playerId}}`)
      .order("created_at", { ascending: false });
    return data?.map(mapMatch) ?? [];
  });

  return { matches: data ?? [], loaded: !isLoading };
}

export function usePlayerEvents(
  playerId: string
): { events: MatchEvent[]; loaded: boolean } {
  const { data, isLoading } = useSWR(keys.playerEvents(playerId), async () => {
    const { data } = await getSupabase()
      .from("match_events")
      .select("*")
      .eq("player_id", playerId);
    return data?.map(mapMatchEvent) ?? [];
  });

  return { events: data ?? [], loaded: !isLoading };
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
  /** Fetches again; rejects when the fetch fails (for pull-to-refresh). */
  refresh: () => Promise<unknown>;
} {
  const fetchCompetition = async (): Promise<Competition> => {
    const client = getSupabase();
    const [[seasons, snapshots], standings, awards] = await Promise.all([
      // Reading the seasons snapshots any season that just closed, so the
      // snapshots are read after it.
      getGroupSeasons(client, groupId!).then(
        async (seasons) => [seasons, await getGroupSeasonSnapshots(client, groupId!)] as const,
      ),
      getGroupSeasonStandings(client, groupId!),
      getGroupSeasonAwards(client, groupId!),
    ]);
    return { groupId: groupId!, seasons, standings, awards, snapshots };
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
    refresh: () => groupId ? mutate(fetchCompetition(), { revalidate: false }) : Promise.resolve(),
  };
}
