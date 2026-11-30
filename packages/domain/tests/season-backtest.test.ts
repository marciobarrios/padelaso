import { describe, expect, it } from "vitest";

import {
  calibration,
  groupBySeason,
  matchOutcome,
  matchResult,
  parseScore,
  replayElo,
  seasonKey,
  seasonStandings,
  sortChronologically,
  spearman,
  weekKey,
  type ReplayMatch,
} from "../src/season-backtest";

const TZ = "Europe/Madrid";
let seq = 0;

function m(date: string, team1: string, team2: string, score: string, createdAt?: string): ReplayMatch {
  seq++;
  return {
    id: `m${String(seq).padStart(3, "0")}`,
    date,
    createdAt,
    team1: team1.split(",") as [string, string],
    team2: team2.split(",") as [string, string],
    sets: parseScore(score),
  };
}

describe("matchOutcome", () => {
  it("decides by sets won, not games", () => {
    expect(matchOutcome(m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-0 4-6 7-6"))).toBe("team1");
    expect(matchOutcome(m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-0 6-7 5-7"))).toBe("team2");
  });

  it("treats equal sets won as a draw, including a single tied set", () => {
    expect(matchOutcome(m("2026-01-05T20:00:00Z", "a,b", "c,d", "8-8"))).toBe("draw");
    expect(matchOutcome(m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-0 3-6"))).toBe("draw");
  });

  it("voids a match with no played set", () => {
    expect(matchOutcome({ sets: [] })).toBeNull();
    expect(matchOutcome({ sets: [{ team1Score: 0, team2Score: 0 }] })).toBeNull();
  });
});

describe("matchResult", () => {
  it("drops matches without four distinct players", () => {
    const short = { ...m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1"), team2: ["c"] as unknown as [string, string] };
    expect(matchResult(short)).toBeNull();
    expect(matchResult(m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1"))).toBe("team1");
    expect(seasonStandings([short], "uncapped", TZ)).toEqual([]);
    expect(replayElo([short]).predictions).toEqual([]);
  });

  it("drops matches marked unfinished", () => {
    expect(matchResult({ ...m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1"), finished: false })).toBeNull();
  });
});

describe("season and week boundaries", () => {
  it("uses the group's local calendar quarter", () => {
    // 23:30 UTC on 30 September is 01:30 on 1 October in Madrid (CEST).
    expect(seasonKey("2026-09-30T23:30:00Z", TZ)).toBe("2026-Q4");
    expect(seasonKey("2026-09-30T23:30:00Z", "UTC")).toBe("2026-Q3");
    // 23:30 UTC on 31 December is already 1 January in Madrid (CET).
    expect(seasonKey("2026-12-31T23:30:00Z", TZ)).toBe("2027-Q1");
  });

  it("starts weeks on the local Monday", () => {
    expect(weekKey("2026-11-29T23:30:00Z", TZ)).toBe("2026-11-30"); // Sun 23:30Z = Mon 00:30 CET
    expect(weekKey("2026-11-29T20:00:00Z", TZ)).toBe("2026-11-23");
  });

  it("splits a week that crosses a quarter boundary into each season", () => {
    // Tue 30 Sep and Thu 2 Oct 2026 share a week but not a season.
    const seasons = groupBySeason(
      [m("2026-09-30T18:00:00Z", "a,b", "c,d", "6-1"), m("2026-10-02T18:00:00Z", "a,b", "c,d", "6-1")],
      TZ,
    );
    expect([...seasons.keys()]).toEqual(["2026-Q3", "2026-Q4"]);
  });

  it("orders same-instant matches by recording time, then id", () => {
    const later = m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1", "2026-01-05T20:10:00Z");
    const earlier = m("2026-01-05T20:00:00Z", "a,b", "c,d", "1-6", "2026-01-05T20:05:00Z");
    expect(sortChronologically([later, earlier]).map((x) => x.id)).toEqual([earlier.id, later.id]);
  });
});

describe("seasonStandings", () => {
  const matches = [
    m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1"),
    m("2026-01-05T20:30:00Z", "a,c", "b,d", "6-4"),
    m("2026-01-05T21:00:00Z", "a,d", "b,c", "5-5"),
  ];

  it("awards 3/2/1 and ranks by points, wins, then game difference per match", () => {
    const rows = seasonStandings(matches, "uncapped", TZ);
    const a = rows.find((r) => r.playerId === "a")!;
    expect(a).toMatchObject({ points: 8, wins: 2, draws: 1, losses: 0, gameDifference: 7, rank: 1 });
    // b: W L D = 6, c: L W D = 6, d: L L D = 4.
    expect(rows.map((r) => [r.playerId, r.points])).toEqual([
      ["a", 8],
      ["b", 6],
      ["c", 6],
      ["d", 4],
    ]);
    // b and c tie on points and wins; b's game difference (+5-2 = +3) beats c's (-5+2 = -3).
    expect(rows.find((r) => r.playerId === "b")!.rank).toBe(2);
    expect(rows.find((r) => r.playerId === "c")!.rank).toBe(3);
  });

  it("breaks a points-and-wins tie on total, not per-match, game difference", () => {
    const list = [
      // a: W, D, L = 6 points, 1 win, GD +4 in 3 matches (1.33 per match).
      m("2026-01-05T20:00:00Z", "a,p", "q,r", "6-0"),
      m("2026-01-05T20:10:00Z", "a,p", "q,r", "2-2"),
      m("2026-01-05T20:20:00Z", "a,p", "q,r", "4-6"),
      // b: W, L, L, L = 6 points, 1 win, GD +5 in 4 matches (1.25 per match).
      m("2026-01-06T20:00:00Z", "b,s", "q,r", "8-0"),
      m("2026-01-06T20:10:00Z", "b,s", "q,r", "5-6"),
      m("2026-01-06T20:20:00Z", "b,s", "q,r", "5-6"),
      m("2026-01-06T20:30:00Z", "b,s", "q,r", "5-6"),
    ];
    const rows = seasonStandings(list, "uncapped", TZ);
    const a = rows.find((r) => r.playerId === "a")!;
    const b = rows.find((r) => r.playerId === "b")!;
    expect([a.points, a.wins, a.gameDifference, b.points, b.wins, b.gameDifference]).toEqual([6, 1, 4, 6, 1, 5]);
    expect(b.rank).toBeLessThan(a.rank!);
  });

  it("shares the rank on an exact tie", () => {
    const rows = seasonStandings([m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1")], "uncapped", TZ);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 3]);
  });

  it("best weeks: sums the best 8 weekly mean scores, so a weekly regular can max out", () => {
    const weekly: ReplayMatch[] = [];
    for (let week = 0; week < 10; week++) {
      const day = new Date(Date.UTC(2026, 0, 5 + week * 7, 20)).toISOString();
      weekly.push(m(day, "a,b", "c,d", "6-1"), m(day, "a,c", "b,d", "6-1"));
    }
    const rows = seasonStandings(weekly, "bestWeeks", TZ);
    const a = rows.find((r) => r.playerId === "a")!;
    expect(a.weeks).toBe(10);
    expect(a.score).toBe(24); // 8 weeks x 3
    expect(rows.find((r) => r.playerId === "b")!.score).toBe(16); // 8 x mean(3, 1)
  });

  it("mean: leaves players below the minimum unranked", () => {
    const rows = seasonStandings(matches, "mean", TZ, { meanMinMatches: 3 });
    expect(rows.every((r) => r.qualified)).toBe(true);
    const strict = seasonStandings(matches, "mean", TZ);
    expect(strict.every((r) => !r.qualified && r.rank === null)).toBe(true);
  });

  it("ignores void matches", () => {
    const rows = seasonStandings([{ ...matches[0], sets: [] }], "uncapped", TZ);
    expect(rows).toEqual([]);
  });
});

describe("replayElo", () => {
  it("starts at 1500 and moves teammates by K x (actual - expected)", () => {
    const { ratings, predictions } = replayElo([m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1")]);
    expect(predictions[0].expected).toBe(0.5);
    expect(ratings.get("a")).toBe(1516);
    expect(ratings.get("b")).toBe(1516);
    expect(ratings.get("c")).toBe(1484);
  });

  it("scores a draw as half a win and stays zero-sum", () => {
    const replay = replayElo([
      m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1"),
      m("2026-01-05T20:30:00Z", "a,b", "c,d", "5-5"),
    ]);
    const total = [...replay.ratings.values()].reduce((s, r) => s + r, 0);
    expect(total).toBeCloseTo(6000, 9);
    expect(replay.ratings.get("a")!).toBeLessThan(1516); // the favourite drew
  });

  it("applies a higher provisional K only to new players", () => {
    const first = m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1");
    const { ratings } = replayElo([first], { provisionalMatches: 5, provisionalK: 64 });
    expect(ratings.get("a")).toBe(1532);
  });

  it("is deterministic regardless of input order", () => {
    const list = [
      m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-1"),
      m("2026-01-06T20:00:00Z", "a,c", "b,d", "2-6"),
      m("2026-01-07T20:00:00Z", "a,d", "b,c", "6-3"),
    ];
    const forward = replayElo(list).ratings;
    const reversed = replayElo([...list].reverse()).ratings;
    expect([...reversed]).toEqual([...forward]);
  });
});

describe("calibration and spearman", () => {
  it("scores perfect and coin-flip predictions", () => {
    expect(calibration([{ matchId: "x", expected: 0.5, actual: 1, minExperience: 0 }]).brier).toBe(0.25);
    expect(calibration([{ matchId: "x", expected: 1, actual: 1, minExperience: 0 }]).brier).toBe(0);
  });

  it("ranks correlation", () => {
    expect(spearman([1, 2, 3], [10, 20, 30])).toBe(1);
    expect(spearman([1, 2, 3], [30, 20, 10])).toBe(-1);
  });
});
