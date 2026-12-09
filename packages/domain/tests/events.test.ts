import { describe, expect, it } from "vitest";
import { matchHighlights } from "../src/events";
import type { MatchEventType } from "../src/types";

const at = (minute: number) => `2026-12-09T19:${String(minute).padStart(2, "0")}:00Z`;
const event = (type: MatchEventType, playerId: string, minute: number) => ({ type, playerId, createdAt: at(minute) });

describe("matchHighlights", () => {
  it.each([
    {
      name: "Showtime first, then hits, then misses, whatever the count",
      events: [event("doble_falta", "a", 1), event("doble_falta", "a", 2), event("ace", "b", 3), event("cinta", "c", 4)],
      expected: [["cinta", "c", 1], ["ace", "b", 1], ["doble_falta", "a", 2]],
    },
    {
      name: "within a kind, the most repeated, then the earliest; a player's repeats count together",
      events: [event("ace", "a", 5), event("remate", "b", 1), event("ace", "a", 6), event("vibora", "c", 2), event("ace", "b", 7)],
      expected: [["ace", "a", 2], ["remate", "b", 1], ["vibora", "c", 1]],
    },
    { name: "no events, no highlights", events: [], expected: [] },
  ])("$name", ({ events, expected }) => {
    expect(matchHighlights(events).map((h) => [h.type, h.playerId, h.count])).toEqual(expected);
  });
});
