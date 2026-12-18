import { useCallback, useEffect, useRef, useState } from "react";
import {
  getGroupElo,
  getGroupSeasonAwards,
  getGroupSeasonSnapshots,
  getGroupSeasonStandings,
  getGroupSeasons,
  getMemberGroup,
  getMemberGroupSettings,
  isUuid,
  listAllGroupMatches,
  listGroupMatchEvents,
  listGroupMatchVotes,
  listGroupPlayers,
  listMatches,
  listPlayerMatchEvents,
  listPlayerMatches,
  type GroupPlayer,
  type GroupSummary,
} from "@padelaso/data/queries";
import type { Match, MatchEvent } from "@padelaso/domain/types";
import { getCombosByMatch, type MatchCombo } from "@padelaso/domain/stats";
import { supabase } from "../auth/client";
import {
  readGroupElo,
  readGroupSeason,
  readGroupStats,
  settleGroupLoad,
  type GroupEloData,
  type GroupLoadState,
  type GroupSeasonData,
  type StatsScreenData,
} from "./group-load";

export type { GroupEloData, GroupLoadState, GroupSeasonData, StatsScreenData };

/** The Hall of Fame's reads: closed seasons' snapshots and the players' names, nothing live. */
export type HallOfFameData = Pick<GroupSeasonData, "group" | "seasons" | "snapshots" | "players">;


export type GroupSeasonState = GroupLoadState<GroupSeasonData>;

export interface GroupStatsData extends GroupSeasonData {
  events: Awaited<ReturnType<typeof listGroupMatchEvents>> | null;
  /** MVP votes, for Resultados' MVP box; null when they couldn't be read. */
  votes: Awaited<ReturnType<typeof listGroupMatchVotes>> | null;
}

async function load(groupId: string, onMember?: (groupId: string) => void): Promise<GroupStatsData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  // Reuse these reads for all-time stats even when there is no season table.
  const players = listGroupPlayers(client, groupId);
  const matches = listAllGroupMatches(client, groupId);
  const events = listGroupMatchEvents(client, groupId).catch(() => null);
  const votes = listGroupMatchVotes(client, groupId).catch(() => null);
  const data = await readGroupSeason({
    member: () =>
      getMemberGroup(client, groupId).then((group) => {
        if (group) onMember?.(group.id);
        return group;
      }),
    seasons: () => getGroupSeasons(client, groupId),
    snapshots: () => getGroupSeasonSnapshots(client, groupId),
    standings: () => getGroupSeasonStandings(client, groupId),
    awards: () => getGroupSeasonAwards(client, groupId),
    players: () => players,
    elo: () => getGroupElo(client, groupId),
    matches: () => matches,
  });
  if (!data) return null;
  return { ...data, players: await players, matches: await matches, events: await events, votes: await votes };
}

async function loadHallOfFame(groupId: string): Promise<HallOfFameData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  // Reading the seasons snapshots any season that just closed, so the snapshots are read after it.
  const seasonsRead = getGroupSeasons(client, groupId);
  const snapshotsRead = seasonsRead.then((seasons) =>
    seasons.seasonsEnabled ? getGroupSeasonSnapshots(client, groupId) : [],
  );
  const playersRead = listGroupPlayers(client, groupId);
  // A non-member's reads fail too: membership decides "missing" before their errors count.
  seasonsRead.catch(() => {});
  snapshotsRead.catch(() => {});
  playersRead.catch(() => {});
  const group = await getMemberGroup(client, groupId);
  if (!group) return null;
  const seasons = await seasonsRead;
  // Disabled seasons show only a notice: the other reads don't matter.
  if (!seasons.seasonsEnabled) return { group, seasons, snapshots: [], players: [] };
  const [snapshots, players] = await Promise.all([snapshotsRead, playersRead]);
  return { group, seasons, snapshots, players };
}

async function loadElo(groupId: string): Promise<GroupEloData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  return readGroupElo({
    member: () => getMemberGroupSettings(client, groupId),
    players: () => listGroupPlayers(client, groupId),
    elo: () => getGroupElo(client, groupId),
  });
}

/** The players screens' reads: the group, and its players with who created each one. */
export interface GroupRosterData {
  group: GroupSummary;
  players: GroupPlayer[];
}

async function loadRoster(groupId: string): Promise<GroupRosterData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  const playersRead = listGroupPlayers(client, groupId);
  // A non-member reads no players: membership decides «missing».
  playersRead.catch(() => {});
  const group = await getMemberGroup(client, groupId);
  if (!group) return null;
  return { group, players: await playersRead };
}

/** The match list's reads: the group, its players and its matches. */
export interface GroupMatchesData extends GroupRosterData {
  matches: Match[];
  /** Each match's combos, for the list's emojis; empty when the events couldn't be read. */
  combos: ReadonlyMap<string, MatchCombo[]>;
}

async function loadMatches(groupId: string): Promise<GroupMatchesData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  // The web's order (MAR-449): newest recorded first.
  const rest = Promise.all([listGroupPlayers(client, groupId), listMatches(client, groupId)]);
  // Only for the combo emojis: the list shows without them when the read fails.
  const events = listGroupMatchEvents(client, groupId).catch(() => []);
  // A non-member reads nothing: membership decides «missing».
  rest.catch(() => {});
  const group = await getMemberGroup(client, groupId);
  if (!group) return null;
  const [[players, matches], matchEvents] = await Promise.all([rest, events]);
  return { group, players, matches, combos: getCombosByMatch(matchEvents) };
}

/**
 * The group's seasons, stored season standings and awards, closed seasons' snapshots,
 * players, Elo ratings and matches: what the web Temporada tab reads. `refresh` keeps the current data
 * on screen and marks it stale when the reload fails (offline).
 */
export function useGroupSeason(groupId: string, onMember?: (groupId: string) => void) {
  // `onMember` runs once membership is confirmed, even if a later read fails.
  const loader = useCallback((id: string) => load(id, onMember), [onMember]);
  return useGroupLoad(groupId, loader);
}

/** «Campeones y salón de la fama»: membership, seasons, snapshots and players only. */
export function useHallOfFame(groupId: string) {
  return useGroupLoad(groupId, loadHallOfFame);
}

/** The players list and the forms that add or edit one (MAR-376). */
export function useGroupRoster(groupId: string) {
  return useGroupLoad(groupId, loadRoster);
}

/** A group's matches, as the web's Partidos tab lists them (MAR-449). */
export function useGroupMatches(groupId: string) {
  return useGroupLoad(groupId, loadMatches);
}

/** A player's matches and events, for their page: the web's reads. Events are null when they couldn't be read. The Elo read beside it decides membership. */
export function usePlayerRecord(groupId: string, playerId: string) {
  const loader = useCallback(
    async (id: string): Promise<{ matches: Match[]; events: MatchEvent[] | null } | null> => {
      if (!supabase || !isUuid(id) || !isUuid(playerId)) return null;
      const [matches, events] = await Promise.all([
        listPlayerMatches(supabase, playerId),
        listPlayerMatchEvents(supabase, playerId).catch(() => null),
      ]);
      return { matches, events };
    },
    [playerId],
  );
  return useGroupLoad(groupId, loader);
}

async function loadStats(groupId: string): Promise<StatsScreenData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  return readGroupStats({
    member: () => getMemberGroup(client, groupId),
    seasons: () => getGroupSeasons(client, groupId),
    standings: () => getGroupSeasonStandings(client, groupId),
    players: () => listGroupPlayers(client, groupId),
    // The web's reads, so both count the same matches, events and votes.
    matches: () => listMatches(client, groupId),
    events: () => listGroupMatchEvents(client, groupId),
    votes: () => listGroupMatchVotes(client, groupId),
  });
}

/** The Stats screen (MAR-613): every match, event and vote of the group, its players and its seasons. */
export function useGroupStats(groupId: string) {
  return useGroupLoad(groupId, loadStats);
}

/** The «Nivel Elo» table and player cards: membership, seasons, players and the rating history. */
export function useGroupElo(groupId: string) {
  return useGroupLoad(groupId, loadElo);
}

function useGroupLoad<T>(groupId: string, loader: (groupId: string) => Promise<T | null>) {
  const [state, setState] = useState<GroupLoadState<T>>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);

  const run = useCallback(
    async (mode: "load" | "refresh") => {
      const id = ++request.current;
      if (mode === "load") setState({ status: "loading" });
      else setRefreshing(true);
      try {
        const data = await loader(groupId);
        if (id !== request.current) return;
        setState((previous) => settleGroupLoad(previous, { data }));
      } catch (error) {
        if (id !== request.current) return;
        setState((previous) => settleGroupLoad(previous, { error }));
      } finally {
        if (id === request.current) setRefreshing(false);
      }
    },
    [groupId, loader],
  );

  useEffect(() => {
    const requests = request;
    void run("load");
    // Unmounting (or a new group) makes any request in flight stale.
    return () => {
      requests.current++;
    };
  }, [run]);

  return {
    state,
    refreshing,
    refresh: () => void run("refresh"),
    retry: () => void run("load"),
  };
}
