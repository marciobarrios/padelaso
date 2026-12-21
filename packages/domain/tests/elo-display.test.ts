import { describe, expect, it } from "vitest";

import { computeGroupElo, type EloMatch } from "../src/elo";
import { getEligibleMatchResult } from "../src/matches";
import {
  eloTrendCoords,
  eloLeaderboard,
  eloStakes,
  getEloTrend,
  getMatchRatingSummary,
  highestElo,
  recentEloByPlayer,
  shownElo,
  shownEloChange,
} from "../src/elo-display";

const GROUP = "g";
let seq = 0;
function m(date: string, team1: string, team2: string, score: string, extra: Partial<EloMatch> = {}): EloMatch {
  seq++;
  return {
    id: `m${String(seq).padStart(3, "0")}`,
    groupId: GROUP,
    date,
    createdAt: date,
    team1: team1.split(","),
    team2: team2.split(","),
    sets: score.split(" ").map((set) => {
      const [team1Score, team2Score] = set.split("-").map(Number);
      return { team1Score, team2Score };
    }),
    ...extra,
  };
}
const day = (n: number) => new Date(Date.UTC(2026, 6, 1 + n, 18)).toISOString();

describe("shown Elo numbers", () => {
  it("rounds ratings to whole numbers, half away from zero", () => {
    expect(shownElo(1599.5)).toBe(1600);
    expect(shownElo(1599.4)).toBe(1599);
  });

});

describe("eloStakes", () => {
  // MAR-555: the stakes shown before a match are the changes the match shows once saved.
  it("matches the change the replay shows for each result, larger while calibrating", () => {
    // a, b, c and d finish calibration; e and f are new, so the teams mix both.
    const history = Array.from({ length: 11 }, (_, i) => m(day(i), "a,b", "c,d", i % 3 ? "6-3" : "4-6"));
    const before = computeGroupElo(GROUP, history).ratings.map((rating) => ({ ...rating, exactRating: rating.rating }));
    const stakes = eloStakes(before, ["a", "e"], ["c", "f"]);
    for (const [result, score] of [["win", "6-2"], ["draw", "6-2 2-6"], ["loss", "2-6"]] as const) {
      const match = m(day(20), "a,e", "c,f", score);
      const summary = getMatchRatingSummary(computeGroupElo(GROUP, [...history, match]).events, match.id)!;
      for (const change of summary.changes) {
        expect(change.result).toBe(change.team === 1 ? result : { win: "loss", draw: "draw", loss: "win" }[result]);
        expect(stakes.get(change.playerId)![change.result]).toBe(change.change);
      }
    }
    expect(stakes.get("e")!.win).toBeGreaterThan(stakes.get("a")!.win);
  });
});

describe("Elo table", () => {
  it("shows a change as the difference of the shown ratings", () => {
    expect(shownEloChange({ ratingBefore: 1520.4, ratingAfter: 1540.8 })).toBe(21);
    expect(shownEloChange({ ratingBefore: 1500, ratingAfter: 1479.6 })).toBe(-20);
  });

  it("ranks players who finished calibration, then lists the rest unranked, leaving out unlisted ones", () => {
    const rating = (playerId: string, value: number, provisional: boolean) =>
      ({ playerId, rating: value, matches: provisional ? 3 : 12, provisional, lastMatchId: "m" });
    const table = eloLeaderboard(
      [rating("a", 1580, true), rating("b", 1560, false), rating("gone", 1550, false), rating("c", 1540, false), rating("d", 1400, true)],
      (id) => id !== "gone",
    );
    expect(table.map(({ rating: r, rank }) => [r.playerId, rank])).toEqual([["b", 1], ["c", 2], ["a", null], ["d", null]]);
  });
});

describe("getMatchRatingSummary", () => {
  it("returns null for a match that is not in the rating history (unfinished or void)", () => {
    const live = m(day(1), "a,b", "c,d", "3-2", { finishedAt: null });
    const elo = computeGroupElo(GROUP, [live]);
    expect(getMatchRatingSummary(elo.events, live.id)).toBeNull();
  });

  it("gives each player the stored before and after, the change between the shown numbers, and season points", () => {
    const draw = m(day(1), "a,b", "c,d", "6-4 4-6");
    const elo = computeGroupElo(GROUP, [draw]);
    const summary = getMatchRatingSummary(elo.events, draw.id)!;
    expect(summary.changes.map((c) => [c.playerId, c.points, c.before, c.after, c.change])).toEqual([
      ["a", 2, 1500, 1500, 0],
      ["b", 2, 1500, 1500, 0],
      ["c", 2, 1500, 1500, 0],
      ["d", 2, 1500, 1500, 0],
    ]);
    expect(summary.teams.map((t) => t.reason)).toEqual(["even", "even"]);
  });

  it("lets partners move by different amounts while one of them is calibrating", () => {
    const history = Array.from({ length: 10 }, (_, i) => m(day(i), "a,b", "c,d", i % 2 ? "6-4" : "4-6"));
    const mixed = m(day(20), "a,e", "c,d", "6-2");
    const elo = computeGroupElo(GROUP, [...history, mixed]);
    const summary = getMatchRatingSummary(elo.events, mixed.id)!;
    const a = summary.changes.find((c) => c.playerId === "a")!;
    const e = summary.changes.find((c) => c.playerId === "e")!;
    expect(a.provisional).toBe(false);
    expect(e.provisional).toBe(true);
    expect(e.change).toBeGreaterThan(a.change);
    expect(a.points).toBe(3);
    expect(summary.changes.find((c) => c.playerId === "c")!.points).toBe(1);
    expect(summary.anyProvisional).toBe(true);
  });

});

describe("getEloTrend", () => {
  const matches = Array.from({ length: 25 }, (_, i) =>
    m(new Date(Date.UTC(2026, 8, 1 + i * 2, 18)).toISOString(), "a,b", "c,d", i % 3 ? "6-3" : "3-6"));
  const elo = computeGroupElo(GROUP, matches);
  const history = elo.events.filter((e) => e.playerId === "a");

  it("keeps the last matches, starting from the rating before the first of them", () => {
    const trend = getEloTrend(history, { last: 20 })!;
    expect(trend.matches).toBe(20);
    expect(trend.points).toHaveLength(21);
    expect(trend.points[0]).toBe(history[5].ratingBefore);
    expect(trend.points.at(-1)).toBe(history.at(-1)!.ratingAfter);
  });

  it("limits a season trend to the matches played in that quarter, in the group's timezone", () => {
    const trend = getEloTrend(history, { season: "2026-Q4", timeZone: "Europe/Madrid" })!;
    const inQ4 = history.filter((e) => e.playedAt >= "2026-10-01");
    expect(trend.matches).toBe(inQ4.length);
    expect(trend.points[0]).toBe(inQ4[0].ratingBefore);
  });

  it("is null without matches in the period", () => {
    expect(getEloTrend(history, { season: "2027-Q1", timeZone: "Europe/Madrid" })).toBeNull();
    expect(getEloTrend([], {})).toBeNull();
  });

});

describe("Elo table and player card helpers", () => {
  const matches = Array.from({ length: 14 }, (_, i) => m(day(i * 2), "a,b", "c,d", i % 4 ? "6-3" : "3-6"));
  const elo = computeGroupElo(GROUP, matches);
  const history = elo.events.filter((e) => e.playerId === "a");

  it("gives each rated player the last ten matches' points and the last match's shown change", () => {
    const recent = recentEloByPlayer(elo.events);
    expect([...recent.keys()].sort()).toEqual(["a", "b", "c", "d"]);
    const a = recent.get("a")!;
    expect(a.points).toHaveLength(11);
    expect(a.points[0]).toBe(history[4].ratingBefore);
    expect(a.points.at(-1)).toBe(history.at(-1)!.ratingAfter);
    expect(a.change).toBe(shownEloChange(history.at(-1)!));
    expect(recentEloByPlayer([]).size).toBe(0);
  });

  it("finds the highest rating reached after a match", () => {
    expect(highestElo(history)).toBe(Math.max(...history.map((e) => e.ratingAfter)));
    expect(highestElo([])).toBeNull();
  });

  it("places trend points left to right with the highest rating at the top", () => {
    const coords = eloTrendCoords([1000, 1020, 990], 100, 40, 4);
    expect(coords).toEqual([
      { x: 0, y: 4 + (1 - 10 / 30) * 32 },
      { x: 50, y: 4 },
      { x: 100, y: 36 },
    ]);
    expect(eloTrendCoords([1000], 100, 40)).toEqual([]);
    expect(eloTrendCoords([1000, 1000], 100, 40, 4).map(({ y }) => y)).toEqual([36, 36]);
  });
});
