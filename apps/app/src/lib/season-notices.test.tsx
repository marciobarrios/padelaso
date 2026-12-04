import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import { noteSeasonsOff, takeSeasonNotice } from "./season-notices";

const seasons = (groupId: string, seasonsEnabled: boolean, backfilled: boolean): GroupSeasons => ({
  groupId,
  timezone: "Europe/Madrid",
  seasonsEnabled,
  seasons: [{ backfilledAt: backfilled ? "2026-12-01T00:00:00Z" : null } as GroupSeasons["seasons"][number]],
});

// Node's own localStorage (no backing file) hides happy-dom's: use a fresh in-memory one.
beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
});

// One-time notices (MAR-236 §4.5, §4.6): each shows once per viewer and group, from browser storage.
describe("takeSeasonNotice", () => {
  it.each([
    {
      name: "retroactive seasons show once per viewer and group",
      visits: [
        ["ana", "g1", true, true, "retroactive"],
        ["ana", "g1", true, true, null],
        ["ana", "g2", true, true, "retroactive"],
        ["luis", "g1", true, true, "retroactive"],
      ],
    },
    { name: "no notice without retroactive seasons", visits: [["ana", "g1", true, false, null]] },
    {
      name: "seasons back on after the viewer saw them off: the re-enabled notice, once, instead of the retroactive one",
      visits: [
        ["ana", "g1", false, true, null],
        ["ana", "g1", true, true, "reenabled"],
        ["ana", "g1", true, true, null],
        // A second off/on cycle: still once per viewer and group.
        ["ana", "g1", false, true, null],
        ["ana", "g1", true, true, null],
      ],
    },
    {
      name: "seasons off seen in another group or by another viewer don't count",
      visits: [
        ["ana", "g2", false, false, null],
        ["luis", "g1", false, false, null],
        ["ana", "g1", true, false, null],
      ],
    },
  ] as const)("$name", ({ visits }) => {
    for (const [user, group, enabled, backfilled, expected] of visits) {
      expect(takeSeasonNotice(user, seasons(group, enabled, backfilled))).toBe(expected);
    }
  });

  it("counts seasons seen off in the group settings", () => {
    noteSeasonsOff("ana", "g1");
    expect(takeSeasonNotice("ana", seasons("g1", true, false))).toBe("reenabled");
  });
});
