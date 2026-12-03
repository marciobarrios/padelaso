import { describe, expect, it } from "vitest";

import {
  ELO_CALIBRATION_K,
  ELO_CALIBRATION_MATCHES,
  ELO_INITIAL_RATING,
  ELO_K,
  computeGroupElo,
  expectedScore,
  playerRatingHistory,
  roundRating,
  type EloMatch,
  type RatingEvent,
} from "../src/elo";
import { replayElo } from "../src/season-backtest";

const GROUP = "group-a";
let seq = 0;

/** A match on `date`; team strings are "a,b"; score "6-4 3-6". */
function m(date: string, team1: string, team2: string, score: string, extra: Partial<EloMatch> = {}): EloMatch {
  seq++;
  return {
    id: `m${String(seq).padStart(4, "0")}`,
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

/** `count` wins for a,b over c,d, one per day from 1 January 2026. */
function streak(count: number, team1 = "a,b", team2 = "c,d") {
  return Array.from({ length: count }, (_, i) =>
    m(`2026-01-${String(i + 1).padStart(2, "0")}T20:00:00Z`, team1, team2, "6-2"));
}

const byPlayer = (events: RatingEvent[], matchId: string) =>
  Object.fromEntries(events.filter((e) => e.matchId === matchId).map((e) => [e.playerId, e]));

describe("approved constants (MAR-232)", () => {
  it("starts at 1500 with K=64 for the first 10 matches, then K=32", () => {
    expect(ELO_INITIAL_RATING).toBe(1500);
    expect(ELO_CALIBRATION_K).toBe(64);
    expect(ELO_CALIBRATION_MATCHES).toBe(10);
    expect(ELO_K).toBe(32);
  });
});

describe("computeGroupElo fixtures", () => {
  it("equal teams: each winner gains K/2 and each loser drops K/2 (cold start, K=64)", () => {
    const match = m("2026-01-01T20:00:00Z", "a,b", "c,d", "6-4");
    const { events, ratings } = computeGroupElo(GROUP, [match]);
    const e = byPlayer(events, match.id);
    for (const id of ["a", "b"]) {
      expect(e[id]).toMatchObject({
        ratingBefore: 1500, ratingAfter: 1532, delta: 32, expected: 0.5, actual: 1,
        result: "win", k: 64, provisional: true, matchNumber: 1, team: 1,
      });
    }
    for (const id of ["c", "d"]) {
      expect(e[id]).toMatchObject({ ratingBefore: 1500, ratingAfter: 1468, delta: -32, actual: 0, result: "loss" });
    }
    expect(ratings.map((r) => [r.playerId, r.rating, r.matches, r.provisional])).toEqual([
      ["a", 1532, 1, true], ["b", 1532, 1, true], ["c", 1468, 1, true], ["d", 1468, 1, true],
    ]);
  });

  it("draw between equal teams changes nothing", () => {
    const match = m("2026-01-01T20:00:00Z", "a,b", "c,d", "8-8");
    const e = byPlayer(computeGroupElo(GROUP, [match]).events, match.id);
    expect(Object.values(e).map((x) => [x.result, x.actual, x.delta])).toEqual([
      ["draw", 0.5, 0], ["draw", 0.5, 0], ["draw", 0.5, 0], ["draw", 0.5, 0],
    ]);
  });

  it("expected win moves little and an upset moves a lot (established players, K=32)", () => {
    const history = streak(10);
    const expectedWin = m("2026-02-01T20:00:00Z", "a,b", "c,d", "6-3");
    const upset = m("2026-02-02T20:00:00Z", "a,b", "c,d", "3-6");
    const { events } = computeGroupElo(GROUP, [...history, expectedWin, upset]);

    const win = byPlayer(events, expectedWin.id);
    expect(win.a.k).toBe(ELO_K);
    expect(win.a.provisional).toBe(false);
    expect(win.a.expected).toBeGreaterThan(0.85);
    expect(win.a.delta).toBeCloseTo(ELO_K * (1 - win.a.expected), 1);
    expect(win.a.delta).toBeLessThan(5);

    const shock = byPlayer(events, upset.id);
    expect(shock.c.expected).toBeLessThan(0.15);
    expect(shock.c.delta).toBeCloseTo(ELO_K * (1 - shock.c.expected), 1);
    expect(shock.c.delta).toBeGreaterThan(27);
    expect(shock.a.delta).toBe(-shock.c.delta);
  });

  it("equal K is zero-sum and symmetric with mixed ratings", () => {
    const history = [...streak(10), ...streak(10, "a,c", "b,d")];
    const mixed = m("2026-02-01T20:00:00Z", "a,d", "b,c", "6-4");
    const e = byPlayer(computeGroupElo(GROUP, [...history, mixed]).events, mixed.id);
    expect(new Set(Object.values(e).map((x) => x.k))).toEqual(new Set([ELO_K]));
    expect(e.a.delta).toBe(e.d.delta);
    expect(e.b.delta).toBe(e.c.delta);
    expect(e.a.delta).toBe(-e.b.delta);
    expect(e.a.expected + e.b.expected).toBeCloseTo(1, 10);
    expect(e.a.teamRating).toBe(roundRating((e.a.ratingBefore + e.d.ratingBefore) / 2));
  });

  it("cold start: a newcomer calibrates at K=64 against established K=32 players", () => {
    const history = streak(10, "a,b", "c,d");
    const debut = m("2026-02-01T20:00:00Z", "a,new", "c,d", "6-4");
    const e = byPlayer(computeGroupElo(GROUP, [...history, debut]).events, debut.id);
    expect(e.new).toMatchObject({ ratingBefore: 1500, k: 64, provisional: true, matchNumber: 1 });
    expect(e.a).toMatchObject({ k: 32, provisional: false, matchNumber: 11 });
    // Same expectation for teammates, different K: not zero-sum.
    expect(e.new.expected).toBe(e.a.expected);
    expect(e.new.delta).toBeCloseTo(2 * e.a.delta, 0);
  });

  it("mixed K drifts the group's total rating by the newcomer's extra K, and only while someone calibrates", () => {
    // a-d calibrate together, then e plays 10 calibration matches with them, then 5 more.
    const day = (month: number, d: number) => `2026-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}T20:00:00Z`;
    const settled = streak(10);
    const debuts = Array.from({ length: 10 }, (_, i) =>
      m(day(2, i + 1), i % 2 ? "e,a" : "e,c", i % 2 ? "c,d" : "a,b", i % 3 ? "6-3" : "3-6"));
    const later = Array.from({ length: 5 }, (_, i) => m(day(3, i + 1), "e,b", "a,c", i % 2 ? "6-4" : "4-6"));
    const { events, ratings } = computeGroupElo(GROUP, [...settled, ...debuts, ...later]);
    const inMatch = (id: string) => events.filter((e) => e.matchId === id);
    const drift = (id: string) => inMatch(id).reduce((sum, e) => sum + e.delta, 0);

    for (const match of [...settled, ...later]) {
      expect(new Set(inMatch(match.id).map((e) => e.k)).size).toBe(1);
      expect(drift(match.id)).toBeCloseTo(0, 9);
    }
    let total = 0;
    for (const match of debuts) {
      const e = byPlayer(events, match.id).e;
      expect(e.k).toBe(ELO_CALIBRATION_K);
      expect(inMatch(match.id).filter((x) => x.playerId !== "e").every((x) => x.k === ELO_K)).toBe(true);
      // Teammates share the expectation, so the sum is the newcomer's extra K on their result; deltas round to 0.1.
      const extra = (ELO_CALIBRATION_K - ELO_K) * (e.actual - e.expected);
      expect(Math.abs(drift(match.id) - extra)).toBeLessThanOrEqual(0.2);
      expect(Math.abs(drift(match.id))).toBeGreaterThan(1);
      total += drift(match.id);
    }
    // No other source of drift: the group's ratings sum to 5 × 1500 plus the calibration drift.
    const sum = ratings.reduce((acc, r) => acc + r.rating, 0);
    expect(Math.abs(sum - 5 * ELO_INITIAL_RATING - total)).toBeLessThanOrEqual(0.5);
  });

  it("calibration ends after 10 matches: K=64 on match 10, K=32 on match 11", () => {
    const { events, ratings } = computeGroupElo(GROUP, streak(11));
    const a = playerRatingHistory(events, "a");
    expect(a.map((e) => e.k)).toEqual([...Array(10).fill(64), 32]);
    expect(a.map((e) => e.provisional)).toEqual([...Array(10).fill(true), false]);
    expect(ratings.find((r) => r.playerId === "a")).toMatchObject({ matches: 11, provisional: false });
    expect(computeGroupElo(GROUP, streak(9)).ratings[0]).toMatchObject({ matches: 9, provisional: true });
  });

  it("uses pre-match ratings for both teams' expectations", () => {
    const history = streak(3);
    const next = m("2026-02-01T20:00:00Z", "a,c", "b,d", "6-4");
    const e = byPlayer(computeGroupElo(GROUP, [...history, next]).events, next.id);
    const team1 = (e.a.ratingBefore + e.c.ratingBefore) / 2;
    const team2 = (e.b.ratingBefore + e.d.ratingBefore) / 2;
    expect(e.a.expected).toBe(roundRating(expectedScore(team1, team2), 4));
    expect(e.b.expected).toBe(roundRating(expectedScore(team2, team1), 4));
  });
});

describe("rounding", () => {
  it("rounds half away from zero, symmetrically", () => {
    expect(roundRating(1.25)).toBe(1.3);
    expect(roundRating(-1.25)).toBe(-1.3);
    expect(roundRating(1.005, 2)).toBe(1.01);
    expect(roundRating(-0)).toBe(0);
  });

  it("keeps full precision internally: rounding never feeds back into later matches", () => {
    const matches = [
      ...streak(10),
      ...Array.from({ length: 40 }, (_, i) =>
        m(`2026-03-${String((i % 28) + 1).padStart(2, "0")}T${String(10 + (i % 10)).padStart(2, "0")}:00:00Z`,
          i % 2 ? "a,c" : "a,d", i % 2 ? "b,d" : "b,c", i % 3 ? "6-4" : "4-6")),
    ];
    const reference = replayElo(
      matches.map((x) => ({ ...x, date: String(x.date), createdAt: String(x.createdAt), team1: x.team1 as [string, string], team2: x.team2 as [string, string] })),
      { k: 32, provisionalK: 64, provisionalMatches: 10 },
    );
    for (const r of computeGroupElo(GROUP, matches).ratings) {
      expect(r.rating).toBe(roundRating(reference.ratings.get(r.playerId)!));
    }
  });
});

describe("chronology and replay", () => {
  it("orders by played date, then recording time, then id, whatever the input order", () => {
    const sameDay = "2026-01-05T20:00:00Z";
    const first = m(sameDay, "a,b", "c,d", "6-4", { id: "z", createdAt: "2026-01-05T21:00:00Z" });
    const second = m(sameDay, "a,c", "b,d", "6-4", { id: "y", createdAt: "2026-01-05T22:00:00Z" });
    const third = m(sameDay, "a,d", "b,c", "6-4", { id: "x", createdAt: "2026-01-05T22:00:00Z" });
    const fourth = m(sameDay, "a,b", "c,d", "4-6", { id: "y2", createdAt: "2026-01-05T22:00:00Z" });
    const earlier = m("2026-01-04T20:00:00Z", "a,b", "c,d", "4-6", { createdAt: "2026-01-10T00:00:00Z" });
    const order = [earlier.id, first.id, third.id, second.id, fourth.id];
    const inputs = [[first, second, third, fourth, earlier], [fourth, third, earlier, second, first]];
    const results = inputs.map((list) => computeGroupElo(GROUP, list));
    for (const result of results) {
      expect([...new Set(result.events.map((e) => e.matchId))]).toEqual(order);
      expect(result.events.map((e) => e.sequence)).toEqual(order.flatMap((_, i) => [i, i, i, i]));
    }
    expect(results[0]).toEqual(results[1]);
  });

  it("orders by the microseconds Postgres stores, not just milliseconds", () => {
    const date = "2026-01-05T20:00:00+00:00";
    const later = m(date, "a,b", "c,d", "6-4", { id: "a-first-by-id", createdAt: "2026-01-05T21:00:00.123456+00:00" });
    const earlier = m(date, "a,c", "b,d", "6-4", { id: "b-second-by-id", createdAt: "2026-01-05T21:00:00.123455+00:00" });
    const { events } = computeGroupElo(GROUP, [later, earlier]);
    expect(events.map((e) => e.matchId).filter((id, i, all) => all.indexOf(id) === i)).toEqual([earlier.id, later.id]);
    expect(events[0].playedAt).toBe("2026-01-05T20:00:00.000Z");
  });

  it("accepts Date values and ISO strings alike", () => {
    const iso = m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-4");
    const dated = { ...iso, date: new Date(String(iso.date)), createdAt: new Date(String(iso.createdAt)) };
    expect(computeGroupElo(GROUP, [dated])).toEqual(computeGroupElo(GROUP, [iso]));
  });

  it("never applies the same match twice", () => {
    const matches = streak(3);
    const once = computeGroupElo(GROUP, matches);
    const twice = computeGroupElo(GROUP, [...matches, ...matches, matches[1]]);
    expect(twice).toEqual(once);
    expect(twice.events).toHaveLength(12);
  });

  it("skips ineligible matches without counting them towards calibration", () => {
    const matches = [
      m("2026-01-01T20:00:00Z", "a,b", "c,d", "6-4"),
      m("2026-01-02T20:00:00Z", "a,b", "c,d", "0-0"),
      m("2026-01-03T20:00:00Z", "a", "c,d", "6-4"),
      m("2026-01-04T20:00:00Z", "a,b", "c,d", "6-4", { finished: false }),
      m("2026-01-05T20:00:00Z", "a,b", "c,d", "6-4"),
    ];
    const { events, ratings } = computeGroupElo(GROUP, matches);
    expect([...new Set(events.map((e) => e.matchId))]).toEqual([matches[0].id, matches[4].id]);
    expect(ratings.find((r) => r.playerId === "a")!.matches).toBe(2);
  });

  it("skips a live match passed straight from the database (finishedAt null)", () => {
    const matches = [
      m("2026-01-01T20:00:00Z", "a,b", "c,d", "6-4", { finishedAt: "2026-01-01T21:00:00Z" }),
      m("2026-01-02T20:00:00Z", "a,b", "c,d", "6-4", { finishedAt: null }),
      m("2026-01-03T20:00:00Z", "a,b", "c,d", "6-4"),
    ];
    const { events, ratings } = computeGroupElo(GROUP, matches);
    expect([...new Set(events.map((e) => e.matchId))]).toEqual([matches[0].id, matches[2].id]);
    expect(ratings.find((r) => r.playerId === "a")!.matches).toBe(2);
  });

  it("does not leak later matches into earlier predictions", () => {
    const history = [...streak(5), m("2026-02-01T20:00:00Z", "a,c", "b,d", "6-4")];
    const future = [m("2026-03-01T20:00:00Z", "c,d", "a,b", "6-0"), m("2026-03-02T20:00:00Z", "a,d", "b,c", "6-1")];
    const before = computeGroupElo(GROUP, history).events;
    const after = computeGroupElo(GROUP, [...future, ...history]).events;
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it("carries ratings across quarters and years: no seasonal reset or inactivity decay", () => {
    const q4 = m("2025-12-31T22:30:00Z", "a,b", "c,d", "6-4");
    const q1 = m("2026-01-02T20:00:00Z", "a,b", "c,d", "6-4");
    const muchLater = m("2026-09-30T20:00:00Z", "a,b", "c,d", "4-6");
    const { events } = computeGroupElo(GROUP, [muchLater, q1, q4]);
    const a = playerRatingHistory(events, "a");
    expect(a.map((e) => e.matchId)).toEqual([q4.id, q1.id, muchLater.id]);
    expect(a[1].ratingBefore).toBe(a[0].ratingAfter);
    expect(a[2].ratingBefore).toBe(a[1].ratingAfter);
    expect(a[2].matchNumber).toBe(3);
    expect(a[1].ratingBefore).not.toBe(ELO_INITIAL_RATING);
  });

  it("each player's history chains before → after", () => {
    const { events, ratings } = computeGroupElo(GROUP, [...streak(12), ...streak(5, "a,c", "b,d")]);
    for (const { playerId, rating } of ratings) {
      const history = playerRatingHistory(events, playerId);
      expect(history[0].ratingBefore).toBe(ELO_INITIAL_RATING);
      for (let i = 1; i < history.length; i++) expect(history[i].ratingBefore).toBe(history[i - 1].ratingAfter);
      expect(history.at(-1)!.ratingAfter).toBe(rating);
    }
  });
});

describe("group isolation and performance", () => {
  it("only replays matches of the requested group", () => {
    const own = streak(3);
    const other = streak(3).map((x) => ({ ...x, groupId: "group-b", team1: ["a", "x"] }));
    const result = computeGroupElo(GROUP, [...other, ...own]);
    expect(result).toEqual(computeGroupElo(GROUP, own));
    expect(result.groupId).toBe(GROUP);
    expect(result.ratings.map((r) => r.playerId)).not.toContain("x");
    expect(computeGroupElo("group-c", own)).toEqual({ groupId: "group-c", ratings: [], events: [] });
  });

  it("ranks by rating, then player id; unrated players are absent", () => {
    const { ratings } = computeGroupElo(GROUP, streak(2));
    expect(ratings.map((r) => r.playerId)).toEqual(["a", "b", "c", "d"]);
  });

  it("replays 5,000 matches of 30 players quickly", () => {
    const players = Array.from({ length: 30 }, (_, i) => `p${i}`);
    let state = 7;
    const rand = () => (state = (state * 48271) % 2147483647) / 2147483647;
    const matches: EloMatch[] = Array.from({ length: 5000 }, (_, i) => {
      const pool = [...players].sort(() => rand() - 0.5).slice(0, 4);
      return {
        id: `perf-${i}`, groupId: GROUP,
        date: new Date(Date.UTC(2023, 0, 1) + i * 3_600_000 * 7).toISOString(),
        createdAt: new Date(Date.UTC(2023, 0, 1) + i * 3_600_000 * 7).toISOString(),
        team1: pool.slice(0, 2), team2: pool.slice(2), sets: [{ team1Score: rand() > 0.5 ? 6 : 3, team2Score: 4 }],
      };
    });
    const started = performance.now();
    const { events, ratings } = computeGroupElo(GROUP, matches.reverse());
    const elapsed = performance.now() - started;
    expect(events).toHaveLength(20_000);
    expect(ratings).toHaveLength(30);
    expect(elapsed).toBeLessThan(1000);
  });
});
