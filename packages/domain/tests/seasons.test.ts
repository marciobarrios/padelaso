import { describe, expect, it, vi } from "vitest";

import { getEligibleMatchResult } from "../src/matches";
import { calculatePlayerStats } from "../src/stats";
import {
  SEASON_MIN_MATCHES,
  SEASON_POINTS,
  computeSeasonStandings,
  computeSeasons,
  getSeasonDates,
  getSeasonKey,
  getLocalDate,
  yearIfEarlier,
  getNextPosition,
  getRankMovement,
  getStandingsMovement,
  seasonStandingRows,
  type SeasonMatch,
} from "../src/seasons";
import type { Match } from "../src/types";

const TZ = "Europe/Madrid";
let seq = 0;

/** A match on `date`; `score` is "6-4 3-6", team 1's games first. */
function m(date: string, team1: string, team2: string, score: string, extra: Partial<SeasonMatch> = {}): SeasonMatch {
  seq++;
  return {
    id: `m${String(seq).padStart(4, "0")}`,
    date,
    team1: team1.split(","),
    team2: team2.split(","),
    sets: score
      ? score.split(" ").map((set) => {
          const [team1Score, team2Score] = set.split("-").map(Number);
          return { team1Score, team2Score };
        })
      : [],
    ...extra,
  };
}

/** Standings for 2026-Q4 in Madrid. */
const q4 = (matches: SeasonMatch[]) => computeSeasonStandings(matches, { timeZone: TZ, season: "2026-Q4" });

const row = (table: ReturnType<typeof computeSeasonStandings>, playerId: string) =>
  table.standings.find((standing) => standing.playerId === playerId);

describe("yearIfEarlier", () => {
  it("adds the year only to days before this year in the time zone", () => {
    // 1 January 2026, 00:30 in Madrid; still 2025 in UTC.
    const now = new Date("2025-12-31T23:30:00Z");
    expect(yearIfEarlier("2025-12-31T22:30:00Z", TZ, now)).toEqual({ year: "numeric" });
    expect(yearIfEarlier("2025-12-31T23:10:00Z", TZ, now)).toEqual({});
    expect(yearIfEarlier("2025-12-31T22:30:00Z", "UTC", now)).toEqual({});
  });
});

describe("getEligibleMatchResult", () => {
  it("decides by sets won, whatever the format", () => {
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4"))).toBe("team1");
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-0 4-6 6-7"))).toBe("team2");
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-0 4-6 7-6"))).toBe("team1");
  });

  it("treats equal sets won as a draw: one tied set, or 1-1 in sets", () => {
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "8-8"))).toBe("draw");
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-0 0-6"))).toBe("draw");
    // Games never break a set tie.
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-0 5-7"))).toBe("draw");
  });

  it("never counts an unfinished, void or invalid match, and never as a draw", () => {
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "3-3", { finished: false }))).toBeNull();
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", ""))).toBeNull();
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "c,d", "0-0"))).toBeNull();
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a", "c,d", "6-4"))).toBeNull();
    expect(getEligibleMatchResult(m("2026-10-05T20:00:00Z", "a,b", "a,d", "6-4"))).toBeNull();
  });
});

describe("getSeasonKey and getSeasonDates", () => {
  it("uses calendar quarters in the group's timezone", () => {
    // 23:30 UTC on 30 September is 01:30 on 1 October in Madrid.
    expect(getSeasonKey("2026-09-30T23:30:00Z", TZ)).toBe("2026-Q4");
    expect(getSeasonKey("2026-09-30T23:30:00Z", "UTC")).toBe("2026-Q3");
    expect(getSeasonKey(new Date("2027-01-01T00:30:00Z"), TZ)).toBe("2027-Q1");
  });

  it("formats the local calendar day in the group's timezone", () => {
    expect(getLocalDate("2026-09-30T23:30:00Z", TZ)).toBe("2026-10-01");
    expect(getLocalDate("2026-09-30T23:30:00Z", "UTC")).toBe("2026-09-30");
  });

  it("does not depend on the runtime's en-CA date pattern", () => {
    const format = vi
      .spyOn(Intl.DateTimeFormat.prototype as unknown as { format: unknown }, "format", "get")
      .mockReturnValue(() => "10/1/2026");
    try {
      expect(getSeasonKey("2026-09-30T23:30:00Z", TZ)).toBe("2026-Q4");
    } finally {
      format.mockRestore();
    }
  });

  it("returns the first and last local day of a quarter", () => {
    expect(getSeasonDates("2026-Q1")).toEqual({ start: "2026-01-01", end: "2026-03-31" });
    expect(getSeasonDates("2028-Q1")).toEqual({ start: "2028-01-01", end: "2028-03-31" });
    expect(getSeasonDates("2026-Q2")).toEqual({ start: "2026-04-01", end: "2026-06-30" });
    expect(getSeasonDates("2026-Q4")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(() => getSeasonDates("2026-Q5")).toThrow();
  });
});

describe("computeSeasonStandings", () => {
  it("gives every player 3 for a win, 2 for a draw and 1 for a loss, with rotating partners", () => {
    const table = q4([
        m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4"),
        m("2026-10-06T20:00:00Z", "a,c", "b,d", "7-7"),
        m("2026-10-07T20:00:00Z", "a,d", "b,c", "2-6"),
      ]);
    expect(SEASON_POINTS).toEqual({ win: 3, draw: 2, loss: 1 });
    expect(row(table, "a")).toMatchObject({ matches: 3, wins: 1, draws: 1, losses: 1, points: 6 });
    expect(row(table, "b")).toMatchObject({ matches: 3, wins: 2, draws: 1, losses: 0, points: 8 });
    expect(row(table, "c")).toMatchObject({ matches: 3, wins: 1, draws: 1, losses: 1, points: 6 });
    expect(row(table, "d")).toMatchObject({ matches: 3, wins: 0, draws: 1, losses: 2, points: 4 });
  });

  it("counts a multi-set match once, with every game in the game difference", () => {
    const table = q4([m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4 3-6 7-5")]);
    expect(row(table, "a")).toMatchObject({
      matches: 1,
      points: 3,
      gamesFor: 16,
      gamesAgainst: 15,
      gameDifference: 1,
      gameDifferencePerMatch: 1,
      winRate: 1,
    });
    expect(row(table, "c")).toMatchObject({ points: 1, gameDifference: -1, winRate: 0 });
    expect(table.metrics).toEqual({ matches: 1, excludedMatches: 0, draws: 0, players: 4, points: 8 });
  });

  it("scores nothing for unfinished or void matches and reports them as excluded", () => {
    const table = q4([
        m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4"),
        m("2026-10-06T20:00:00Z", "a,b", "c,d", "4-4", { finished: false }),
        m("2026-10-07T20:00:00Z", "a,b", "c,d", ""),
        m("2026-10-08T20:00:00Z", "a", "c,d", "6-1"),
      ]);
    expect(row(table, "a")).toMatchObject({ matches: 1, draws: 0, points: 3 });
    expect(row(table, "c")).toMatchObject({ matches: 1, draws: 0, points: 1 });
    expect(table.matches).toHaveLength(1);
    expect(table.metrics).toMatchObject({ matches: 1, excludedMatches: 3, draws: 0 });
  });

  it("skips a live match passed straight from the database (finishedAt null)", () => {
    const table = q4([
      m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4", { finishedAt: "2026-10-05T21:00:00Z" }),
      m("2026-10-06T20:00:00Z", "a,b", "c,d", "6-4", { finishedAt: null }),
      m("2026-10-07T20:00:00Z", "a,b", "c,d", "6-4"),
    ]);
    expect(row(table, "a")).toMatchObject({ matches: 2, points: 6 });
    expect(table.metrics).toMatchObject({ matches: 2, excludedMatches: 1 });
  });

  it("scores the fourth and later matches in a week normally: no weekly or season cap", () => {
    const week = ["05", "05", "06", "07", "08", "09", "10"].map((day, index) =>
      m(`2026-10-${day}T${18 + (index % 3)}:00:00Z`, "a,b", "c,d", "6-3"),
    );
    const table = q4(week);
    expect(row(table, "a")).toMatchObject({ matches: 7, wins: 7, points: 21 });
    expect(table.matches.map((match) => match.players[0].points)).toEqual([3, 3, 3, 3, 3, 3, 3]);
  });

  it("adds up every match of a full quarter: 39 matches over 13 weeks, no cap on points", () => {
    const day = 86_400_000;
    const results = ["6-3", "3-6", "6-6"];
    const quarter = Array.from({ length: 39 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 9, 1, 19) + Math.floor(index / 3) * 7 * day + (index % 3) * day);
      return m(date.toISOString(), "a,b", "c,d", results[index % 3]);
    });
    const table = q4(quarter);
    expect(row(table, "a")).toMatchObject({ matches: 39, wins: 13, draws: 13, losses: 13, points: 13 * 3 + 13 * 2 + 13 });
    expect(row(table, "c")).toMatchObject({ matches: 39, points: 78 });
  });

  it("repeats the same pairing without diminishing points", () => {
    const repeats = Array.from({ length: 5 }, (_, index) => m(`2026-11-0${index + 1}T20:00:00Z`, "a,b", "c,d", "6-2"));
    const table = q4(repeats);
    expect(row(table, "a")?.points).toBe(15);
    expect(row(table, "d")?.points).toBe(5);
  });

  it("ignores events and MVP votes: only the result scores", () => {
    const match = {
      ...m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4"),
      events: [{ playerId: "c", type: "ace" }],
      votes: [{ votedForPlayerId: "d", voteType: "mvp" }],
    };
    const table = q4([match]);
    expect(row(table, "c")?.points).toBe(1);
    expect(row(table, "d")?.points).toBe(1);
  });

  it("ranks by points, then wins: a draw-heavy record ranks below more wins", () => {
    // a: W L L (5 points, 1 win). e: D D L (5 points, 0 wins).
    const table = q4([
        m("2026-10-05T20:00:00Z", "a,x1", "y1,y2", "6-0"),
        m("2026-10-06T20:00:00Z", "a,x2", "y3,y4", "0-6"),
        m("2026-10-07T20:00:00Z", "a,x3", "y5,y6", "0-6"),
        m("2026-10-08T20:00:00Z", "e,x4", "z1,z2", "4-4"),
        m("2026-10-09T20:00:00Z", "e,x5", "z3,z4", "4-4"),
        m("2026-10-10T20:00:00Z", "e,x6", "z5,z6", "0-6"),
      ]);
    const a = row(table, "a");
    const e = row(table, "e");
    expect(a).toMatchObject({ points: 5, wins: 1 });
    expect(e).toMatchObject({ points: 5, wins: 0 });
    expect(a!.rank).toBeLessThan(e!.rank);
  });

  it("ranks by points and wins, then total game difference (not per match)", () => {
    // p and q each win once (3 points, 1 win); p by 6-0 (+6), q by 6-4 (+2).
    const table = q4([
        m("2026-10-05T20:00:00Z", "p,x1", "y1,y2", "6-0"),
        m("2026-10-06T20:00:00Z", "q,x2", "y3,y4", "6-4"),
      ]);
    expect(row(table, "p")).toMatchObject({ rank: 1, points: 3, wins: 1, gameDifference: 6 });
    expect(row(table, "q")).toMatchObject({ rank: 3, points: 3, wins: 1, gameDifference: 2 });
    // x1 shares p's record exactly, so they share rank 1; x2 shares q's rank 3.
    expect(row(table, "x1")?.rank).toBe(1);
    expect(row(table, "x2")?.rank).toBe(3);
  });

  it("uses total, not per-match, game difference when match counts differ", () => {
    // r: W L L, games +6 -1 -1 = +4 total (+1.33 per match).
    // s: W D, games +3 0 = +3 total (+1.5 per match). Total puts r first; per match would put s first.
    const table = q4([
        m("2026-10-05T20:00:00Z", "r,x1", "y1,y2", "6-0"),
        m("2026-10-06T20:00:00Z", "r,x2", "y3,y4", "5-6"),
        m("2026-10-07T20:00:00Z", "r,x3", "y5,y6", "5-6"),
        m("2026-10-08T20:00:00Z", "s,x4", "z1,z2", "6-3"),
        m("2026-10-09T20:00:00Z", "s,x5", "z3,z4", "5-5"),
      ]);
    const r = row(table, "r")!;
    const s = row(table, "s")!;
    expect(r).toMatchObject({ points: 5, wins: 1, gameDifference: 4 });
    expect(s).toMatchObject({ points: 5, wins: 1, gameDifference: 3, gameDifferencePerMatch: 1.5 });
    expect(r.gameDifferencePerMatch).toBeCloseTo(1.3333, 4);
    expect(r.rank).toBeLessThan(s.rank);
  });

  it("shares the rank on an exact tie (1, 1, 3) and reports co-champions", () => {
    const table = q4([m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4")]);
    expect(table.standings.map((standing) => [standing.playerId, standing.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
      ["d", 3],
    ]);
    expect(table.leaders).toEqual(["a", "b"]);
  });

  it("reports the points to the next position above, null for the leaders", () => {
    const table = q4([
        m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4"),
        m("2026-10-06T20:00:00Z", "a,c", "b,d", "6-4"),
      ]);
    // a 6, b 4 (W L, +0), c 4 (L W, +0), d 2.
    expect(row(table, "a")).toMatchObject({ rank: 1, pointsToNextPosition: null });
    expect(row(table, "b")).toMatchObject({ rank: 2, pointsToNextPosition: 2 });
    expect(row(table, "c")).toMatchObject({ rank: 2, pointsToNextPosition: 2 });
    expect(row(table, "d")).toMatchObject({ rank: 4, pointsToNextPosition: 2 });
  });

  it("reports zero points to the next position when tied on points but behind on wins", () => {
    const table = q4([
        m("2026-10-05T20:00:00Z", "a,x1", "y1,y2", "6-0"),
        m("2026-10-06T20:00:00Z", "a,x2", "y3,y4", "0-6"),
        m("2026-10-07T20:00:00Z", "e,x3", "z1,z2", "4-4"),
        m("2026-10-08T20:00:00Z", "e,x4", "z3,z4", "4-4"),
      ]);
    expect(row(table, "a")).toMatchObject({ points: 4, wins: 1 });
    expect(row(table, "e")).toMatchObject({ points: 4, wins: 0, pointsToNextPosition: 0 });
  });

  it("marks who meets the minimum sample without hiding anyone from the table", () => {
    const matches = Array.from({ length: SEASON_MIN_MATCHES }, (_, index) =>
      m(`2026-10-${String(index + 5).padStart(2, "0")}T20:00:00Z`, "a,b", index === 0 ? "c,v" : "c,d", "6-4"),
    );
    const table = q4(matches);
    expect(SEASON_MIN_MATCHES).toBe(6);
    expect(row(table, "a")).toMatchObject({ matches: 6, meetsMinimum: true });
    expect(row(table, "d")).toMatchObject({ matches: 5, meetsMinimum: false });
    expect(row(table, "v")).toMatchObject({ matches: 1, meetsMinimum: false, rank: 5 });
  });

  it("returns per-match points and rank movement for each player in the match", () => {
    const table = q4([
        m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-4"),
        m("2026-10-06T20:00:00Z", "c,d", "a,e", "6-1"),
      ]);
    expect(table.matches[0].players).toEqual([
      { playerId: "a", outcome: "win", points: 3, totalPoints: 3, rankBefore: null, rankAfter: 1, rankDelta: null },
      { playerId: "b", outcome: "win", points: 3, totalPoints: 3, rankBefore: null, rankAfter: 1, rankDelta: null },
      { playerId: "c", outcome: "loss", points: 1, totalPoints: 1, rankBefore: null, rankAfter: 3, rankDelta: null },
      { playerId: "d", outcome: "loss", points: 1, totalPoints: 1, rankBefore: null, rankAfter: 3, rankDelta: null },
    ]);
    // After match 2: c, d 4 points (1 win) rank 1; a 4 points (1 win, game difference -3) rank 3;
    // b 3 rank 4; e 1 rank 5.
    expect(table.matches[1].players).toEqual([
      { playerId: "c", outcome: "win", points: 3, totalPoints: 4, rankBefore: 3, rankAfter: 1, rankDelta: 2 },
      { playerId: "d", outcome: "win", points: 3, totalPoints: 4, rankBefore: 3, rankAfter: 1, rankDelta: 2 },
      { playerId: "a", outcome: "loss", points: 1, totalPoints: 4, rankBefore: 1, rankAfter: 3, rankDelta: -2 },
      { playerId: "e", outcome: "loss", points: 1, totalPoints: 1, rankBefore: null, rankAfter: 5, rankDelta: null },
    ]);
  });

  it("only counts matches in the requested quarter", () => {
    const table = q4([m("2026-09-30T18:00:00Z", "a,b", "c,d", "6-4"), m("2026-09-30T23:30:00Z", "a,b", "c,d", "6-4")]);
    expect(row(table, "a")?.points).toBe(3);
    expect(table.metrics.matches).toBe(1);
  });

  it("orders by date, then recording time, then id", () => {
    const later = m("2026-10-05T20:00:00Z", "c,d", "a,b", "6-0", { id: "z", createdAt: "2026-10-05T22:00:00Z" });
    const earlier = m("2026-10-05T20:00:00Z", "a,b", "c,d", "6-0", { id: "y", createdAt: "2026-10-05T21:00:00Z" });
    const table = q4([later, earlier]);
    expect(table.matches.map((match) => match.matchId)).toEqual(["y", "z"]);
  });

  it("orders by the microseconds Postgres stores, as Elo does (MAR-251)", () => {
    const date = "2026-10-05T20:00:00Z";
    const later = m(date, "c,d", "a,b", "6-0", { id: "a-first-by-id", createdAt: "2026-10-05T21:00:00.123456+00:00" });
    const earlier = m(date, "a,b", "c,d", "6-0", { id: "b-second-by-id", createdAt: "2026-10-05T21:00:00.123455+00:00" });
    const table = q4([later, earlier]);
    expect(table.matches.map((match) => match.matchId)).toEqual(["b-second-by-id", "a-first-by-id"]);
  });
});

describe("computeSeasons", () => {
  const history = [
    m("2026-04-07T20:00:00Z", "a,b", "c,d", "6-4"),
    m("2026-05-07T20:00:00Z", "a,b", "c,d", "6-4"),
    m("2026-07-07T20:00:00Z", "c,d", "a,b", "6-4"),
    m("2026-10-07T20:00:00Z", "a,c", "b,d", "4-4"),
  ];

  it("starts every quarter at zero, historical quarters included", () => {
    const seasons = computeSeasons(history, { timeZone: TZ });
    expect(seasons.map((season) => season.season)).toEqual(["2026-Q2", "2026-Q3", "2026-Q4"]);
    expect(row(seasons[0], "a")?.points).toBe(6);
    expect(row(seasons[1], "a")).toMatchObject({ points: 1, matches: 1, losses: 1 });
    expect(row(seasons[1], "c")).toMatchObject({ points: 3, rank: 1 });
    expect(row(seasons[2], "a")).toMatchObject({ points: 2, draws: 1 });
    expect(seasons[2].matches[0].players[0].rankBefore).toBeNull();
  });

  it("returns the same output for any input order and for Date or string dates", () => {
    const expected = computeSeasons(history, { timeZone: TZ });
    const shuffled = [history[2], history[0], history[3], history[1]].map((match) => ({
      ...match,
      date: new Date(match.date as string),
    }));
    expect(computeSeasons(shuffled, { timeZone: TZ })).toEqual(expected);
  });

  it("uses the full history, beyond 1,000 matches", () => {
    const many: SeasonMatch[] = [];
    for (let index = 0; index < 1200; index++) {
      const day = new Date(Date.UTC(2025, 0, 1, 19) + index * 12 * 60 * 60 * 1000).toISOString();
      many.push(m(day, "a,b", "c,d", index % 2 ? "6-4" : "4-6"));
    }
    const seasons = computeSeasons(many, { timeZone: TZ });
    const counted = seasons.reduce((sum, season) => sum + season.metrics.matches, 0);
    expect(counted).toBe(1200);
    expect(seasons.length).toBeGreaterThan(5);
    for (const season of seasons) {
      expect(row(season, "a")!.matches).toBe(season.metrics.matches);
    }
  });

  it("leaves the input and all-time stats unchanged", () => {
    const matches: Match[] = history.map((match) => ({
      ...match,
      team1: [...match.team1],
      team2: [...match.team2],
      sets: [...match.sets],
      groupId: "g",
      createdAt: match.date,
    }));
    const before = JSON.stringify(matches);
    const allTime = calculatePlayerStats("a", matches);
    computeSeasons(Object.freeze(matches.map((match) => Object.freeze(match))), { timeZone: TZ });
    expect(JSON.stringify(matches)).toBe(before);
    expect(calculatePlayerStats("a", matches)).toEqual(allTime);
  });

  it("leaves a deleted player out from the quarter of deletion on, keeping earlier quarters and everyone else's results", () => {
    const kept = computeSeasons(history, { timeZone: TZ });
    // "a" deleted on 1 October 2026 in Madrid (still 30 September in UTC): 2026-Q4.
    const seasons = computeSeasons(history, {
      timeZone: TZ,
      deletedPlayers: new Map([["a", "2026-09-30T22:30:00Z"]]),
    });
    expect(seasons.slice(0, 2)).toEqual(kept.slice(0, 2));
    expect(row(seasons[2], "a")).toBeUndefined();
    expect(seasons[2].standings.map((standing) => standing.playerId).sort()).toEqual(["b", "c", "d"]);
    for (const playerId of ["b", "c", "d"]) {
      const { rank: _before, pointsToNextPosition: _gapBefore, ...before } = row(kept[2], playerId)!;
      const { rank: _after, pointsToNextPosition: _gapAfter, ...after } = row(seasons[2], playerId)!;
      expect(after).toEqual(before);
    }
    expect(seasons[2].matches[0].players.map((player) => player.playerId)).toEqual(["c", "b", "d"]);
    expect(seasons[2].metrics).toMatchObject({ matches: 1, players: 3 });
  });

  it("skips quarters with no eligible match", () => {
    const seasons = computeSeasons(
      [m("2026-04-07T20:00:00Z", "a,b", "c,d", "6-4"), m("2026-07-07T20:00:00Z", "a,b", "c,d", "", { finished: false })],
      { timeZone: TZ },
    );
    expect(seasons.map((season) => season.season)).toEqual(["2026-Q2"]);
  });

  // MAR-263: the stored projection has no rows for such a quarter, so the read omits it too.
  it("skips quarters whose every player was deleted in them or earlier", () => {
    const seasons = computeSeasons(
      [m("2026-04-07T20:00:00Z", "a,b", "c,d", "6-4"), m("2026-07-07T20:00:00Z", "a,b", "c,d", "6-4"),
        m("2026-10-07T20:00:00Z", "a,b", "c,d", "6-4")],
      {
        timeZone: TZ,
        deletedPlayers: new Map([
          ["a", "2026-05-01T10:00:00Z"], ["b", "2026-06-01T10:00:00Z"],
          ["c", "2026-07-08T10:00:00Z"], ["d", "2026-08-01T10:00:00Z"],
        ]),
      },
    );
    expect(seasons.map((season) => season.season)).toEqual(["2026-Q2"]);
    expect(seasons[0].standings.map((standing) => standing.playerId).sort()).toEqual(["c", "d"]);
  });
});

describe("getNextPosition", () => {
  // a 6 pts alone at the top; b and c 4 pts with one win and level games
  // (shared 2nd); d 4 pts from two draws (no wins: 4th on the tie-break).
  const table = q4([
    m("2026-10-01T20:00:00Z", "a,b", "e,f", "6-4"),
    m("2026-10-02T20:00:00Z", "a,c", "e,f", "6-4"),
    m("2026-10-03T20:00:00Z", "g,h", "b,c", "6-4"),
    m("2026-10-04T20:00:00Z", "d,i", "j,k", "6-6"),
    m("2026-10-05T20:00:00Z", "d,l", "n,o", "6-6"),
  ]);
  const hint = (playerId: string) => getNextPosition(table.standings, playerId);

  it("tells the sole leader they are first", () => {
    expect(row(table, "a")!.rank).toBe(1);
    expect(hint("a")).toEqual({ kind: "leader" });
  });

  it("names the other players on a shared rank, never the player themself", () => {
    expect(hint("b")).toEqual({ kind: "tied", playerIds: ["c"], rank: 2 });
    expect(hint("c")).toEqual({ kind: "tied", playerIds: ["b"], rank: 2 });
  });

  it("calls a split on equal points a tie-break, not a tie", () => {
    expect(row(table, "d")).toMatchObject({ points: 4, rank: 4 });
    expect(hint("d")).toEqual({ kind: "tiebreak", playerIds: ["b", "c"], rank: 2 });
  });

  it("gives the gap in points to the nearest higher rank", () => {
    const gap = q4([
      m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4"),
      m("2026-10-02T20:00:00Z", "a,c", "b,d", "6-4"),
    ]);
    // a 6; b and c 4 (shared 2nd); d 2.
    expect(getNextPosition(gap.standings, "d")).toEqual({ kind: "gap", points: 2, rank: 2 });
  });

  it("marks co-leaders as tied at rank 1", () => {
    const tied = q4([m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4")]);
    expect(getNextPosition(tied.standings, "a")).toEqual({ kind: "tied", playerIds: ["b"], rank: 1 });
  });

  it("returns null for a player who is not in the table", () => {
    expect(hint("zz")).toBeNull();
  });
});

describe("getRankMovement", () => {
  const options = { timeZone: TZ, season: "2026-Q4" };

  it("compares each rank with the table before the season's last match day", () => {
    const movement = getRankMovement([
      m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4"),
      m("2026-10-08T18:00:00Z", "c,d", "a,e", "6-1"),
      m("2026-10-08T20:00:00Z", "c,d", "b,e", "6-1"),
    ], options);
    // Before 8 October: a,b 1st, c,d 3rd. After: c,d 1st, a,b 3rd.
    expect(movement.get("c")).toBe(2);
    expect(movement.get("d")).toBe(2);
    expect(movement.get("a")).toBe(-2);
    expect(movement.get("b")).toBe(-2);
    // First match of the season on the last day: nothing to compare.
    expect(movement.get("e")).toBeNull();
  });

  it("splits match days on the group's local calendar, not UTC", () => {
    const movement = getRankMovement([
      m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4"),
      m("2026-10-08T21:30:00Z", "c,d", "a,b", "6-1"),
      // 00:30 on 9 October in Madrid: the last match day on its own.
      m("2026-10-08T22:30:00Z", "c,d", "a,b", "6-1"),
    ], options);
    // c,d already led after 8 October (better games), so nobody moved on the 9th.
    expect(movement.get("c")).toBe(0);
    expect(movement.get("a")).toBe(0);
  });

  it("has nothing to compare for a single match day, and is empty with no matches", () => {
    expect(getRankMovement([m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4")], options).get("a")).toBeNull();
    expect(getRankMovement([], options).size).toBe(0);
  });

  it("ignores unfinished matches and other quarters when finding the last match day", () => {
    const movement = getRankMovement([
      m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4"),
      m("2026-10-08T20:00:00Z", "c,d", "a,b", "6-1"),
      m("2026-10-09T20:00:00Z", "c,d", "a,b", "3-1", { finished: false }),
      m("2027-01-09T20:00:00Z", "a,b", "c,d", "6-1"),
    ], options);
    expect(movement.get("c")).toBe(2);
  });
});

describe("seasonStandingRows", () => {
  // Same table as getNextPosition: a alone 1st; b and c share 2nd; d 4th on
  // the tie-break with the same points as b and c; the rest below.
  const table = q4([
    m("2026-10-01T20:00:00Z", "a,b", "e,f", "6-4"),
    m("2026-10-02T20:00:00Z", "a,c", "e,f", "6-4"),
    m("2026-10-03T20:00:00Z", "g,h", "b,c", "6-4"),
    m("2026-10-04T20:00:00Z", "d,i", "j,k", "6-6"),
    m("2026-10-05T20:00:00Z", "d,l", "n,o", "6-6"),
  ]);
  const rows = new Map(seasonStandingRows(table.standings).map((r) => [r.standing.playerId, r]));

  it("keeps the standings order", () => {
    expect(seasonStandingRows(table.standings).map((r) => r.standing)).toEqual(table.standings);
  });

  it("marks players on a shared rank", () => {
    expect(rows.get("a")).toMatchObject({ shared: false, tiebreak: false });
    expect(rows.get("b")).toMatchObject({ shared: true, tiebreak: false });
    expect(rows.get("c")).toMatchObject({ shared: true, tiebreak: false });
  });

  it("marks a player split from the rank above only by the tie-break", () => {
    expect(rows.get("d")).toMatchObject({ shared: false, tiebreak: true });
  });

  it("is empty for an empty table", () => {
    expect(seasonStandingRows([])).toEqual([]);
  });
});

describe("getStandingsMovement", () => {
  const matches = [
    m("2026-10-01T20:00:00Z", "a,b", "c,d", "6-4"),
    m("2026-10-02T20:00:00Z", "c,x", "a,b", "6-4"),
    m("2026-07-01T20:00:00Z", "a,b", "c,d", "6-4"), // Q3: not this season
  ];
  const options = { timeZone: TZ, season: "2026-Q4", startsAt: "2026-09-30T22:00:00Z" };

  it("leaves out players the stored table leaves out, so movement matches the ranks shown", () => {
    const deleted = new Map([["x", options.startsAt]]);
    const stored = computeSeasonStandings(matches, { timeZone: TZ, season: "2026-Q4", deletedPlayers: deleted }).standings;
    expect(stored.map((s) => s.playerId)).not.toContain("x");
    expect(getStandingsMovement(matches, stored, options))
      .toEqual(getRankMovement(matches, { timeZone: TZ, season: "2026-Q4", deletedPlayers: deleted }));
  });

  it("equals getRankMovement when everyone is listed", () => {
    const standings = q4(matches).standings;
    expect(getStandingsMovement(matches, standings, options)).toEqual(getRankMovement(matches, { timeZone: TZ, season: "2026-Q4" }));
  });
});
