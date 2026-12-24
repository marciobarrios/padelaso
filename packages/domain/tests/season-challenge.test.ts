import { describe, expect, it } from "vitest";

import { seasonChallengeGoal } from "../src/season-challenge";

const MADRID = "Europe/Madrid";
const played = (count: number, date: string, finishedAt: string | null = date) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${date}-${index}`,
    date,
    finishedAt,
    team1: ["ana", "bea"] as [string, string],
    team2: ["cris", "dani"] as [string, string],
    sets: [{ team1Score: 6, team2Score: 4 }],
  }));

describe("seasonChallengeGoal", () => {
  const Q2 = "2026-05-10T18:00:00Z";
  const Q3 = "2026-08-10T18:00:00Z";
  const Q4 = "2026-11-10T18:00:00Z";

  it.each([
    ["no matches", [], 12],
    ["only this season's matches", played(30, Q4), 12],
    ["a tenth more than last season, rounded up", played(41, Q3), 46],
    ["an exact tenth", played(70, Q3), 77],
    ["at least two more", played(10, Q3), 12],
    ["a first season of a few days", played(1, Q3), 6],
    ["the last season played, not the best one", [...played(40, Q2), ...played(20, Q3), ...played(9, Q4)], 22],
    ["skips a season without matches", played(20, Q2), 22],
    ["a match never finished doesn't count", [...played(20, Q2), ...played(5, Q3, null)], 22],
  ])("%s", (_, matches, goal) => {
    expect(seasonChallengeGoal(matches, { timeZone: MADRID, season: "2026-Q4" })).toBe(goal);
  });

  it("splits seasons at midnight in the group's timezone", () => {
    // 30 September 22:30 UTC is already October in Madrid, and still September in New York.
    const matches = played(20, "2026-09-30T22:30:00Z");
    expect(seasonChallengeGoal(matches, { timeZone: MADRID, season: "2026-Q4" })).toBe(12);
    expect(seasonChallengeGoal(matches, { timeZone: "America/New_York", season: "2026-Q4" })).toBe(22);
  });
});
