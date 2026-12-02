import { useCallback, useEffect, useRef, useState } from "react";
import {
  getGroupElo,
  getGroupSeasonAwards,
  getGroupSeasonSnapshots,
  getGroupSeasonStandings,
  getGroupSeasons,
  getMemberGroup,
  isUuid,
  listAllGroupMatches,
  listGroupPlayers,
  type GroupSummary,
  type PlayerSummary,
  type SeasonSnapshot,
  type StoredSeasonAward,
} from "@padelaso/data/queries";
import type { GroupElo, PlayerRating } from "@padelaso/domain/elo";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import type { SeasonStandingsTable } from "@padelaso/domain/seasons";
import type { Match } from "@padelaso/domain/types";
import { supabase } from "../auth/client";

export interface GroupSeasonData {
  group: GroupSummary;
  seasons: GroupSeasons;
  tables: SeasonStandingsTable[];
  /** Every version of every closed season's snapshot, oldest first (MAR-240). */
  snapshots: SeasonSnapshot[];
  /** Each quarter's stored awards: live until the quarter closes (MAR-239). */
  awards: { season: string; awards: StoredSeasonAward[] }[];
  players: PlayerSummary[];
  ratings: PlayerRating[];
  matches: Match[];
}

/** The Hall of Fame's reads: closed seasons' snapshots and the players' names, nothing live. */
export type HallOfFameData = Pick<GroupSeasonData, "group" | "seasons" | "snapshots" | "players">;

/** «Nivel Elo»: never resets and doesn't depend on seasons, which only give the timezone and the season period. */
export interface GroupEloData {
  group: GroupSummary;
  seasons: Pick<GroupSeasons, "seasonsEnabled" | "timezone">;
  players: PlayerSummary[];
  elo: GroupElo;
}

export type GroupLoadState<T> =
  | { status: "loading" }
  /** Not a group, or not one of the caller's (RLS makes them indistinguishable). */
  | { status: "missing" }
  | { status: "failed" }
  /** `stale`: the last refresh failed, so this is the previous load. */
  | { status: "ready"; data: T; stale: boolean };

export type GroupSeasonState = GroupLoadState<GroupSeasonData>;

async function load(groupId: string): Promise<GroupSeasonData | null> {
  if (!supabase || !isUuid(groupId)) return null;
  const client = supabase;
  // Reading the seasons brings them up to date, so a rollover shows on the next load.
  const seasonsRead = getGroupSeasons(client, groupId);
  // Reading the seasons snapshots any season that just closed, so the snapshots are read after it.
  const snapshotsRead = seasonsRead.then((seasons) =>
    seasons.seasonsEnabled ? getGroupSeasonSnapshots(client, groupId) : [],
  );
  const tableReads = Promise.all([
    getGroupSeasonStandings(client, groupId),
    getGroupSeasonAwards(client, groupId),
    listGroupPlayers(client, groupId),
    getGroupElo(client, groupId),
    listAllGroupMatches(client, groupId),
  ]);
  // A non-member's reads fail too: membership decides "missing" before their errors count.
  seasonsRead.catch(() => {});
  snapshotsRead.catch(() => {});
  tableReads.catch(() => {});
  const group = await getMemberGroup(client, groupId);
  if (!group) return null;
  const seasons = await seasonsRead;
  // Disabled seasons show only a notice: the table reads don't matter.
  if (!seasons.seasonsEnabled)
    return { group, seasons, tables: [], snapshots: [], awards: [], players: [], ratings: [], matches: [] };
  const [[tables, awards, players, elo, matches], snapshots] = await Promise.all([tableReads, snapshotsRead]);
  return { group, seasons, tables, snapshots, awards, players, ratings: elo.ratings, matches };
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
  const reads = Promise.all([getGroupSeasons(client, groupId), listGroupPlayers(client, groupId), getGroupElo(client, groupId)]);
  // A non-member's reads fail too: membership decides "missing" before their errors count.
  reads.catch(() => {});
  const group = await getMemberGroup(client, groupId);
  if (!group) return null;
  const [{ seasonsEnabled, timezone }, players, elo] = await reads;
  return { group, seasons: { seasonsEnabled, timezone }, players, elo };
}

/**
 * The group's seasons, stored season standings and awards, closed seasons' snapshots,
 * players, Elo ratings and matches: what the web Temporada tab reads. `refresh` keeps the current data
 * on screen and marks it stale when the reload fails (offline).
 */
export function useGroupSeason(groupId: string) {
  return useGroupLoad(groupId, load);
}

/** «Campeones y salón de la fama»: membership, seasons, snapshots and players only. */
export function useHallOfFame(groupId: string) {
  return useGroupLoad(groupId, loadHallOfFame);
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
        setState(data ? { status: "ready", data, stale: false } : { status: "missing" });
      } catch {
        if (id !== request.current) return;
        setState((previous) =>
          previous.status === "ready" ? { ...previous, stale: true } : { status: "failed" },
        );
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
