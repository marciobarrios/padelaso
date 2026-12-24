import { describe, expect, it } from "vitest";

import { weekStreak } from "../src/week-streak";

const MADRID = "Europe/Madrid";
const played = (...dates: string[]) => dates.map((date) => ({ date, finishedAt: date }));

describe("weekStreak", () => {
  // Thursday 24 December 2026; its week starts on Monday 21.
  const now = "2026-12-24T12:00:00Z";

  it.each([
    ["no matches", [], { current: 0, record: 0 }],
    ["this week only", ["2026-12-22T18:00:00Z"], { current: 1, record: 1 }],
    ["two matches in one week count once", ["2026-12-21T18:00:00Z", "2026-12-23T18:00:00Z"], { current: 1, record: 1 }],
    ["not played yet this week", ["2026-12-09T18:00:00Z", "2026-12-16T18:00:00Z"], { current: 2, record: 2 }],
    ["a whole week missed", ["2026-12-02T18:00:00Z", "2026-12-09T18:00:00Z"], { current: 0, record: 2 }],
    [
      "starts again after a gap, in any order",
      ["2026-12-22T18:00:00Z", "2026-11-18T18:00:00Z", "2026-11-25T18:00:00Z", "2026-12-02T18:00:00Z", "2026-12-16T18:00:00Z"],
      { current: 2, record: 3 },
    ],
    ["a match dated in a later week", ["2026-12-22T18:00:00Z", "2026-12-29T18:00:00Z"], { current: 1, record: 1 }],
  ])("%s", (_, dates, expected) => {
    expect(weekStreak(played(...dates), MADRID, now)).toEqual(expected);
  });

  it("runs across the new year and both clock changes", () => {
    expect(weekStreak(played("2026-12-30T18:00:00Z", "2027-01-05T18:00:00Z"), MADRID, "2027-01-06T12:00:00Z").current).toBe(2);
    // Clocks change on 29 March and 25 October 2026.
    expect(weekStreak(played("2026-03-25T18:00:00Z", "2026-03-31T18:00:00Z"), MADRID, "2026-04-01T12:00:00Z").current).toBe(2);
    expect(weekStreak(played("2026-10-21T18:00:00Z", "2026-10-27T18:00:00Z"), MADRID, "2026-10-28T12:00:00Z").current).toBe(2);
  });

  it("a week ends on Sunday at midnight in the group's timezone", () => {
    // Sunday 20 December 23:30 UTC is Monday 21 in Madrid and still Sunday in New York.
    const matches = played("2026-12-16T18:00:00Z", "2026-12-20T23:30:00Z");
    expect(weekStreak(matches, MADRID, now).current).toBe(2);
    expect(weekStreak(matches, "America/New_York", now).current).toBe(1);
    // The same instant as «now»: last played in the week of 7 December.
    const earlier = played("2026-12-09T18:00:00Z");
    expect(weekStreak(earlier, MADRID, "2026-12-20T23:30:00Z").current).toBe(0);
    expect(weekStreak(earlier, "America/New_York", "2026-12-20T23:30:00Z").current).toBe(1);
  });

  it("a match still being scored doesn't count", () => {
    expect(weekStreak([{ date: "2026-12-22T18:00:00Z", finishedAt: null }], MADRID, now)).toEqual({ current: 0, record: 0 });
  });
});
