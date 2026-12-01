import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupElo } from "@padelaso/domain/elo";

const { getGroupElo } = vi.hoisted(() => ({ getGroupElo: vi.fn() }));
vi.mock("@padelaso/data/queries", () => ({ getGroupElo, listMatches: vi.fn() }));
vi.mock("./supabase", () => ({ getBrowserClient: () => ({}) }));

import { invalidate, keys, useGroupElo } from "./supabase-hooks";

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
