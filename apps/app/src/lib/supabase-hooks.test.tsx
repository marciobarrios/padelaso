import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupElo } from "@padelaso/domain/elo";

const { getGroupElo, getGroupSeasons, getGroupSeasonStandings, getGroupSeasonAwards, getGroupSeasonSnapshots } =
  vi.hoisted(() => ({
    getGroupElo: vi.fn(), getGroupSeasons: vi.fn(), getGroupSeasonStandings: vi.fn(),
    getGroupSeasonAwards: vi.fn(async (): Promise<unknown[]> => []), getGroupSeasonSnapshots: vi.fn(async (): Promise<unknown[]> => []),
  }));
vi.mock("@padelaso/data/queries", () => ({
  getGroupElo, getGroupSeasons, getGroupSeasonStandings, getGroupSeasonAwards, getGroupSeasonSnapshots, listMatches: vi.fn(),
  getSeasonChallenges: vi.fn(async () => []),
}));
vi.mock("./supabase", () => ({ getBrowserClient: () => ({}) }));

import { invalidate, keys, useCompetition, useGroupElo } from "./supabase-hooks";

const elo = (groupId: string, rating: number): GroupElo => ({
  groupId,
  ratings: [{ playerId: "ana", rating, matches: 12, provisional: false, lastMatchId: "m" }],
  events: [],
});

describe("useGroupElo", () => {
  let version = 0;
  beforeEach(() => {
    getGroupElo.mockReset();
    getGroupElo.mockImplementation(async (_client: unknown, groupId: string) => elo(groupId, 1500 + version));
  });

  it("reads the active group's Elo and switches with the group", async () => {
    const { result, rerender } = renderHook(({ groupId }) => useGroupElo(groupId), {
      initialProps: { groupId: "switch-a" },
    });
    await waitFor(() => expect(result.current.elo?.groupId).toBe("switch-a"));

    rerender({ groupId: "switch-b" });
    await waitFor(() => expect(result.current.elo?.groupId).toBe("switch-b"));
    expect(getGroupElo).toHaveBeenLastCalledWith(expect.anything(), "switch-b");
  });

  it("refetches when the group's matches change", async () => {
    const { result } = renderHook(() => useGroupElo("refresh"));
    await waitFor(() => expect(result.current.elo?.ratings[0].rating).toBe(1500));

    version = 18;
    await act(() => invalidate(keys.matches("refresh")));
    await waitFor(() => expect(result.current.elo?.ratings[0].rating).toBe(1518));
  });

  it("fetches nothing without a group", () => {
    const { result } = renderHook(() => useGroupElo(undefined));
    expect(result.current.elo).toBeUndefined();
    expect(getGroupElo).not.toHaveBeenCalled();
  });
});

describe("useCompetition", () => {
  it("refetches the season standings when the group's matches change, and never reads Elo", async () => {
    let points = 3;
    getGroupElo.mockReset();
    getGroupSeasons.mockImplementation(async (_client: unknown, groupId: string) =>
      ({ groupId, timezone: "Europe/Madrid", seasonsEnabled: true, seasons: [] }));
    getGroupSeasonStandings.mockImplementation(async () => [{ season: "2026-Q4", standings: [{ points }], leaders: [] }]);
    const { result } = renderHook(() => useCompetition("season-refresh"));
    await waitFor(() => expect(result.current.competition?.standings[0].standings[0].points).toBe(3));

    points = 6;
    await act(() => invalidate(keys.matches("season-refresh")));
    await waitFor(() => expect(result.current.competition?.standings[0].standings[0].points).toBe(6));
    expect(getGroupSeasons).toHaveBeenLastCalledWith(expect.anything(), "season-refresh");
    expect(getGroupElo).not.toHaveBeenCalled();
  });

  it("reads the closed seasons' snapshots after the seasons, so a season that just closed is in them", async () => {
    const calls: string[] = [];
    getGroupSeasons.mockImplementation(async (_client: unknown, groupId: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      calls.push("seasons");
      return { groupId, timezone: "Europe/Madrid", seasonsEnabled: true, seasons: [] };
    });
    getGroupSeasonStandings.mockImplementation(async () => []);
    getGroupSeasonSnapshots.mockImplementation(async () => {
      calls.push("snapshots");
      return [{ season: "2026-Q3", version: 1 }];
    });
    getGroupSeasonAwards.mockImplementation(async () => [{ season: "2026-Q4", awards: [] }]);
    const { result } = renderHook(() => useCompetition("season-close"));
    await waitFor(() => expect(result.current.competition?.snapshots).toHaveLength(1));
    expect(calls).toEqual(["seasons", "snapshots"]);
    expect(result.current.competition?.awards).toEqual([{ season: "2026-Q4", awards: [] }]);
    expect(getGroupSeasonAwards).toHaveBeenLastCalledWith(expect.anything(), "season-close");
  });
});
