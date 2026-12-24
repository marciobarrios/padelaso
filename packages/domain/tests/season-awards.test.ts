import { describe, expect, it } from "vitest";

import { computeGroupElo, type EloMatch } from "../src/elo";
import {
  SEASON_AWARD_RULES,
  computeSeasonAwards,
  getSeasonAwardProgress,
  getSeasonAwardState,
  getWeekStart,
  type SeasonAward,
  type SeasonAwardType,
} from "../src/season-awards";
import type { SeasonChallenge } from "../src/season-challenge";
import type { SeasonOptions } from "../src/seasons";

const GROUP = "group-a";
const TZ = "Europe/Madrid";
let seq = 0;

/** A match `day` days after 1 January 2026 at 20:00 UTC; teams "a,b"; score "6-4 3-6". */
function m(day: number, team1: string, team2: string, score = "6-2"): EloMatch {
  seq++;
  const date = new Date(Date.UTC(2026, 0, 1 + day, 20)).toISOString();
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
  };
}

/** `count` matches from `from`, one a day, team 1 winning. */
const run = (count: number, team1: string, team2: string, from = 0, score = "6-2") =>
  Array.from({ length: count }, (_, i) => m(from + i, team1, team2, score));

function awardsOf(matches: EloMatch[], options: Partial<SeasonOptions> & { challenges?: SeasonChallenge[] } = {}) {
  const tables = computeSeasonAwards(matches, computeGroupElo(GROUP, matches).events, { timeZone: TZ, ...options });
  return Object.fromEntries(tables.map((t) => [t.season, t.awards]));
}

/** Holders of one award, as "player" or "player@week". */
const holders = (awards: SeasonAward[], award: SeasonAwardType) =>
  awards.filter((a) => a.award === award).map((a) => (a.weekStart ? `${a.playerId}@${a.weekStart}` : a.playerId));

describe("approved thresholds (MAR-239)", () => {
  it("records the catalog minimums", () => {
    expect(SEASON_AWARD_RULES).toMatchObject({
      champion: { minMatches: 6 },
      podium: { minMatches: 6, places: 3 },
      most_improved: { minMatches: 10 },
      best_win_rate: { minMatches: 15 },
      on_fire: { minStreak: 4 },
      giant_killer: { maxExpected: 0.35 },
      dream_team: { minMatchesTogether: 5 },
      unbeaten_week: { minMatches: 3 },
    });
  });
});

describe("champion, podium and most matches", () => {
  it("shares rank 1 between co-champions and leaves a place below the minimum vacant", () => {
    // a,b: 6 wins (18 points, rank 1). e,f: 5 wins (15 points, rank 3, below 6 matches).
    const q = awardsOf([...run(6, "a,b", "c,d"), ...run(5, "e,f", "g,h", 10)])["2026-Q1"];
    expect(holders(q, "champion")).toEqual(["a", "b"]);
    // e,f's third place is vacant; c,d (rank 5) are not promoted.
    expect(holders(q, "podium")).toEqual(["a", "b"]);
    expect(q.find((a) => a.award === "champion")!.evidence).toEqual({ rank: 1, points: 18, matches: 6 });
    // Most matches has no minimum and is shared.
    expect(holders(q, "most_matches")).toEqual(["a", "b", "c", "d"]);
  });

  it("has no champion when rank 1 is below the minimum", () => {
    const q = awardsOf(run(5, "a,b", "c,d"))["2026-Q1"];
    expect(holders(q, "champion")).toEqual([]);
    expect(holders(q, "podium")).toEqual([]);
    expect(holders(q, "most_matches")).toEqual(["a", "b", "c", "d"]);
  });
});

describe("challenge met (MAR-779)", () => {
  it("goes to everyone who played, once the season's matches reach its goal", () => {
    const matches = [...run(3, "a,b", "c,d"), m(5, "a,b", "e,f"), m(100, "a,b", "c,d")];
    const met = (goal: number, options: Partial<SeasonOptions> = {}) => {
      const seasons = awardsOf(matches, { challenges: [{ season: "2026-Q1", goal }], ...options });
      expect(holders(seasons["2026-Q2"], "challenge_met")).toEqual([]);
      return seasons["2026-Q1"].filter((a) => a.award === "challenge_met").map((a) => [a.playerId, a.evidence]);
    };
    expect(met(5)).toEqual([]);
    expect(met(4)).toEqual([
      ["a", { matches: 4, goal: 4 }], ["b", { matches: 4, goal: 4 }], ["c", { matches: 3, goal: 4 }],
      ["d", { matches: 3, goal: 4 }], ["e", { matches: 1, goal: 4 }], ["f", { matches: 1, goal: 4 }],
    ]);
    // A player deleted that season holds nothing; their match still counts for the group.
    expect(met(4, { deletedPlayers: new Map([["f", "2026-02-01T12:00:00Z"]]) }).map(([id]) => id)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("best win rate", () => {
  it("needs 15 matches and at least one win", () => {
    const q = awardsOf([...run(14, "a,b", "c,d"), m(20, "c,d", "a,b")])["2026-Q1"];
    expect(holders(q, "best_win_rate")).toEqual(["a", "b"]);
    expect(q.find((a) => a.award === "best_win_rate")!.evidence).toEqual({ wins: 14, matches: 15 });

    expect(holders(awardsOf(run(14, "a,b", "c,d"))["2026-Q1"], "best_win_rate")).toEqual([]);
  });
});

describe("Elo awards: on fire, giant killer, most improved", () => {
  // a,b win 12 in a row, then c,d beat them as clear underdogs, all calibrated.
  const matches = [...run(12, "a,b", "c,d"), m(12, "c,d", "a,b")];
  const elo = computeGroupElo(GROUP, matches);
  const q = computeSeasonAwards(matches, elo.events, { timeZone: TZ })[0].awards;

  it("on fire: the longest win streak, with its first and last match", () => {
    expect(holders(q, "on_fire")).toEqual(["a", "b"]);
    expect(q.find((a) => a.award === "on_fire")!.evidence).toEqual({
      streak: 12,
      fromMatchId: matches[0].id,
      toMatchId: matches[11].id,
    });
  });

  it("giant killer: the win at the lowest pre-match expectation, from pre-match ratings", () => {
    const upset = elo.events.find((e) => e.matchId === matches[12].id && e.playerId === "c")!;
    expect(upset.expected).toBeLessThan(0.35);
    expect(holders(q, "giant_killer")).toEqual(["c", "d"]);
    expect(q.find((a) => a.award === "giant_killer")!.evidence).toEqual({
      matchId: matches[12].id,
      expected: upset.expected,
      teamRating: upset.teamRating,
      opponentRating: upset.opponentRating,
    });
  });

  it("most improved: the largest positive gain over the quarter, 10 matches or more", () => {
    const first = elo.events.find((e) => e.playerId === "a")!;
    const last = elo.events.filter((e) => e.playerId === "a").at(-1)!;
    expect(holders(q, "most_improved")).toEqual(["a", "b"]);
    expect(q.find((a) => a.award === "most_improved")!.evidence).toEqual({
      gain: Math.round((last.ratingAfter - first.ratingBefore) * 10) / 10,
      ratingBefore: 1500,
      ratingAfter: last.ratingAfter,
      matches: 13,
    });
  });

  it("dream team: the pair with the best win rate together", () => {
    expect(holders(q, "dream_team")).toEqual(["a", "b"]);
    expect(q.filter((a) => a.award === "dream_team").map((a) => a.evidence)).toEqual([
      { partners: [{ partnerId: "b", matches: 13, wins: 12, draws: 0, losses: 1, gameDifference: 12 * 4 - 4 }] },
      { partners: [{ partnerId: "a", matches: 13, wins: 12, draws: 0, losses: 1, gameDifference: 12 * 4 - 4 }] },
    ]);
  });

  it("unbeaten week: every Monday-to-Sunday week with 3 or more matches, all won", () => {
    // 1 January 2026 is a Thursday: Thu-Sun (4 wins), then a full week (7 wins),
    // then a win and the loss.
    expect(holders(q, "unbeaten_week")).toEqual(["a@2025-12-29", "a@2026-01-05", "b@2025-12-29", "b@2026-01-05"]);
    expect(q.find((a) => a.award === "unbeaten_week")!.evidence).toEqual({ matches: 4 });
  });

  it("ignores ratings from later matches", () => {
    const later = [...matches, ...run(20, "c,d", "a,b", 100)];
    expect(awardsOf(later)["2026-Q1"]).toEqual(q);
  });
});

describe("thresholds and vacancies", () => {
  it("giant killer needs every player calibrated", () => {
    // Only 6 prior matches: the upset is provisional.
    expect(holders(awardsOf([...run(6, "a,b", "c,d"), m(6, "c,d", "a,b")])["2026-Q1"], "giant_killer")).toEqual([]);
  });

  it("giant killer needs an expected score of 0.35 or less", () => {
    // Alternating results keep the teams close.
    const even = Array.from({ length: 12 }, (_, i) => (i % 2 ? m(i, "c,d", "a,b") : m(i, "a,b", "c,d")));
    expect(holders(awardsOf(even)["2026-Q1"], "giant_killer")).toEqual([]);
  });

  it("on fire needs 4 wins in a row; a draw ends a streak; equal streaks share", () => {
    expect(holders(awardsOf(run(3, "a,b", "c,d"))["2026-Q1"], "on_fire")).toEqual([]);
    const matches = [...run(4, "a,b", "c,d"), m(4, "a,b", "c,d", "6-6"), ...run(4, "c,d", "a,b", 5)];
    const q = awardsOf(matches)["2026-Q1"];
    expect(holders(q, "on_fire")).toEqual(["a", "b", "c", "d"]);
    expect(q.find((a) => a.award === "on_fire" && a.playerId === "a")!.evidence).toMatchObject({ streak: 4 });
  });

  it("dream team needs 5 matches together and breaks ties on wins, then game difference", () => {
    expect(holders(awardsOf(run(4, "a,b", "c,d"))["2026-Q1"], "dream_team")).toEqual([]);
    // Both a,b and e,f win all their matches; e,f won more.
    expect(holders(awardsOf([...run(5, "a,b", "c,d"), ...run(6, "e,f", "g,h", 10)])["2026-Q1"], "dream_team"))
      .toEqual(["e", "f"]);
    // Same record: the larger game difference wins.
    expect(holders(awardsOf([...run(5, "a,b", "c,d", 0, "6-4"), ...run(5, "e,f", "g,h", 10, "6-0")])["2026-Q1"], "dream_team"))
      .toEqual(["e", "f"]);
    // Identical: shared.
    expect(holders(awardsOf([...run(5, "a,b", "c,d"), ...run(5, "e,f", "g,h", 10)])["2026-Q1"], "dream_team"))
      .toEqual(["a", "b", "e", "f"]);
  });

  it("dream team: a player in two tied best pairs holds it once, with both partners", () => {
    const q = awardsOf([...run(5, "a,b", "c,d"), ...run(5, "a,e", "f,g", 10)])["2026-Q1"];
    expect(holders(q, "dream_team")).toEqual(["a", "b", "e"]);
    const record = { matches: 5, wins: 5, draws: 0, losses: 0, gameDifference: 20 };
    expect(q.find((a) => a.award === "dream_team" && a.playerId === "a")!.evidence).toEqual({
      partners: [{ partnerId: "b", ...record }, { partnerId: "e", ...record }],
    });
  });

  it("unbeaten week needs 3 matches", () => {
    // Monday 5 and Tuesday 6 January only.
    expect(holders(awardsOf(run(2, "a,b", "c,d", 4))["2026-Q1"], "unbeaten_week")).toEqual([]);
  });

  it("most improved needs a positive gain", () => {
    const even = Array.from({ length: 12 }, (_, i) => m(i, "a,b", "c,d", "6-6"));
    expect(holders(awardsOf(even)["2026-Q1"], "most_improved")).toEqual([]);
  });

  it("a quarter with no qualifying player has no awards but most matches", () => {
    expect(awardsOf([m(0, "a,b", "c,d")])["2026-Q1"].map((a) => a.award)).toEqual(Array(4).fill("most_matches"));
  });
});

describe("deleted players (MAR-257)", () => {
  it("hold nothing from their deletion quarter on, nor does their pair", () => {
    const matches = [...run(12, "a,b", "c,d"), m(12, "c,d", "a,b")];
    const q = awardsOf(matches, { deletedPlayers: new Map([["a", "2026-02-01T00:00:00Z"]]) })["2026-Q1"];
    expect(q.some((award) => award.playerId === "a")).toBe(false);
    expect(holders(q, "on_fire")).toEqual(["b"]);
    // a,b no longer count as a pair: the next pair takes it.
    expect(holders(q, "dream_team")).toEqual(["c", "d"]);
    expect(holders(q, "giant_killer")).toEqual(["c", "d"]);
    // Deleted in a later quarter: Q1 is unchanged.
    expect(awardsOf(matches, { deletedPlayers: new Map([["a", "2026-05-01T00:00:00Z"]]) })["2026-Q1"])
      .toEqual(awardsOf(matches)["2026-Q1"]);
  });
});

describe("determinism", () => {
  it("is independent of input order, each quarter separately", () => {
    const matches = [...run(12, "a,b", "c,d"), m(12, "c,d", "a,b"), ...run(8, "a,c", "b,d", 95)];
    const forward = awardsOf(matches);
    expect(Object.keys(forward)).toEqual(["2026-Q1", "2026-Q2"]);
    expect(awardsOf([...matches].reverse())).toEqual(forward);
  });
});

describe("helpers", () => {
  it("weeks start on Monday in the group's timezone", () => {
    // Sunday 23:30 UTC is already Monday in Madrid.
    expect(getWeekStart("2026-01-04T23:30:00Z", TZ)).toBe("2026-01-05");
    expect(getWeekStart("2026-01-04T22:30:00Z", TZ)).toBe("2025-12-29");
  });

  it("season awards are live until the season closes; an unbeaten week once it ends", () => {
    const champion = { award: "champion", weekStart: null } as const;
    expect(getSeasonAwardState(champion, { season: "2026-Q1", status: "closing" }, "2026-04-03")).toBe("live");
    expect(getSeasonAwardState(champion, { season: "2026-Q1", status: "closed" }, "2026-04-09")).toBe("final");
    const week = { award: "unbeaten_week", weekStart: "2026-01-05" } as const;
    expect(getSeasonAwardState(week, { season: "2026-Q1", status: "active" }, "2026-01-11")).toBe("live");
    expect(getSeasonAwardState(week, { season: "2026-Q1", status: "active" }, "2026-01-12")).toBe("final");
    // A week that runs into the next quarter ends with this one.
    const split = { award: "unbeaten_week", weekStart: "2026-03-30" } as const;
    expect(getSeasonAwardState(split, { season: "2026-Q1", status: "closing" }, "2026-04-01")).toBe("final");
  });

  it("reports progress toward the match minimums", () => {
    expect(getSeasonAwardProgress({ matches: 8 })).toEqual([
      { award: "champion", matches: 8, required: 6, met: true },
      { award: "podium", matches: 8, required: 6, met: true },
      { award: "most_improved", matches: 8, required: 10, met: false },
      { award: "best_win_rate", matches: 8, required: 15, met: false },
    ]);
  });
});
