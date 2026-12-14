import { describe, expect, it } from "vitest";

import {
  getPlayerRivalries,
  getPlayerVersusMatches,
  getPlayerVersusStats,
  namedRivalries,
  pickRivalryMoments,
  rivalryMomentForMatch,
  type RivalryMoment,
} from "../src/stats";
import type { Match } from "../src/types";

// x, y and z are deleted players: they play, but are never named.
const PLAYERS = ["ana", "bea", "carla", "dani", "eva"].map((id) => ({ id, name: id }));

/** A one-set match on day `day` of January 2026; `score` is team1-team2. */
function g(day: number, team1: string, team2: string, score = "6-2", extra: Partial<Match> = {}): Match {
  const [team1Score, team2Score] = score.split("-").map(Number);
  const date = `2026-01-${String(day).padStart(2, "0")}T18:00:00Z`;
  return {
    id: `d${day}-${team1}-${team2}`,
    groupId: "group",
    date,
    createdAt: date,
    finishedAt: date,
    team1: team1.split(","),
    team2: team2.split(","),
    sets: [{ team1Score, team2Score }],
    ...extra,
  };
}

const times = (days: number[], team1: string, team2: string, score?: string) => days.map((day) => g(day, team1, team2, score));

describe("a player's rivalries", () => {
  const matches = [
    g(1, "ana,bea", "carla,dani"),
    g(2, "ana,bea", "carla,dani", "2-6"),
    g(3, "ana,carla", "dani,eva"),
    g(4, "ana,bea", "carla,dani", "4-4"), // drawn: no winner
    g(5, "ana,bea", "dani,eva", "6-0", { finishedAt: null }), // still scored live
    g(6, "ana,bea", "eva,x"),
  ];

  it("counts decided, finished matches on opposite teams as getPlayerVersusStats does, most played first, then most recent, without deleted players", () => {
    const finished = matches.filter((m) => m.finishedAt !== null);
    const versus = (rival: string) => {
      const v = getPlayerVersusStats("ana", rival, finished);
      return { rivalId: rival, matches: v.matches, wins: v.player1Wins, losses: v.player2Wins, winRate: v.player1Wins / v.matches };
    };
    expect(getPlayerRivalries("ana", matches, PLAYERS)).toEqual([versus("dani"), versus("eva"), versus("carla")]);
    expect(versus("dani")).toMatchObject({ matches: 3, wins: 2, losses: 1 });
  });

  it("doesn't depend on the order the matches were read in", () => {
    expect(getPlayerRivalries("ana", [...matches].reverse(), PLAYERS)).toEqual(getPlayerRivalries("ana", matches, PLAYERS));
  });

  it("lists the head-to-head behind a record, newest first, whatever order the matches come in", () => {
    const listed = getPlayerVersusMatches("ana", "dani", [...matches].reverse());
    expect(listed.map((m) => m.id)).toEqual(["d3-ana,carla-dani,eva", "d2-ana,bea-carla,dani", "d1-ana,bea-carla,dani"]);
    expect(listed).toHaveLength(getPlayerRivalries("ana", matches, PLAYERS).find((r) => r.rivalId === "dani")!.matches);
  });
});

describe("named rivalries", () => {
  it.each([
    ["fewer than 3 matches against anyone", times([1, 2], "ana,x", "bea,y"), { dominates: null, nemesis: null }],
    ["a 50-50 record", [...times([1, 2], "ana,x", "bea,y"), ...times([3, 4], "ana,x", "bea,y", "2-6")], { dominates: null, nemesis: null }],
    [
      "the highest and lowest win rate",
      [...times([1, 2, 3], "ana,x", "bea,y"), ...times([4, 5], "ana,x", "carla,y"), g(6, "ana,x", "carla,y", "2-6"), ...times([7, 8, 9], "ana,x", "dani,y", "2-6"), g(10, "ana,x", "eva,y"), ...times([11, 12], "ana,x", "eva,y", "2-6")],
      { dominates: "bea", nemesis: "dani" },
    ],
    ["a tie in rate: more matches", [...times([1, 2, 3, 4], "ana,x", "carla,y"), ...times([5, 6, 7], "ana,x", "bea,y")], { dominates: "carla", nemesis: null }],
    ["a tie in rate and matches: the most recent", [...times([1, 2, 3], "ana,x", "carla,y", "2-6"), ...times([4, 5, 6], "ana,x", "bea,y", "2-6")], { dominates: null, nemesis: "bea" }],
    ["a tie in rate, matches and date: the name", times([1, 2, 3], "ana,x", "carla,bea"), { dominates: "bea", nemesis: null }],
  ])("%s", (_, matches, expected) => {
    const named = namedRivalries("ana", matches, PLAYERS);
    expect({ dominates: named.dominates?.rivalId ?? null, nemesis: named.nemesis?.rivalId ?? null }).toEqual(expected);
  });
});

describe("a match's rivalry moments", () => {
  // Before day 10, Eva is Ana's and Bea's nemesis (0-3) and they dominate Carla (3-0).
  const history = [...times([1, 2, 3], "ana,bea", "eva,x", "2-6"), ...times([4, 5, 6], "ana,bea", "carla,y")];
  const momentOf = (match: Match, before: Match[], player = "ana") =>
    rivalryMomentForMatch(match, [...before, match], PLAYERS).find((m) => m.playerId === player) ?? null;

  it.each<[string, Match, Match[], Omit<RivalryMoment, "playerId"> | null]>([
    ["revenge on the nemesis", g(10, "ana,dani", "eva,x"), history, { code: "revenge", rivalId: "eva", matches: 4, wins: 1, losses: 3 }],
    ["another loss to the nemesis", g(10, "ana,dani", "eva,x", "2-6"), history, { code: "still_nemesis", rivalId: "eva", matches: 4, wins: 0, losses: 4 }],
    ["a third loss to the same rival", g(10, "ana,bea", "dani,y", "2-6"), times([1, 2], "ana,bea", "dani,y", "2-6"), { code: "new_nemesis", rivalId: "dani", matches: 3, wins: 0, losses: 3 }],
    ["a third win over the same rival", g(10, "ana,bea", "dani,y"), times([1, 2], "ana,bea", "dani,y"), { code: "now_dominates", rivalId: "dani", matches: 3, wins: 3, losses: 0 }],
    ["another win over the dominated rival", g(10, "ana,dani", "carla,x"), history, { code: "dominance_confirmed", rivalId: "carla", matches: 4, wins: 4, losses: 0 }],
    [
      "a loss that ends the dominance",
      g(10, "ana,bea", "carla,y", "2-6"),
      [...times([1, 2], "ana,bea", "carla,y"), g(3, "ana,bea", "carla,y", "2-6")],
      { code: "dominance_lost", rivalId: "carla", matches: 4, wins: 2, losses: 2 },
    ],
    ["no named rivalry involved", g(10, "ana,eva", "dani,x"), history, null],
  ])("%s", (_, match, before, expected) => {
    expect(momentOf(match, before)).toEqual(expected && { playerId: "ana", ...expected });
  });

  it("gives every named player of the match their own moment, in team order", () => {
    const match = g(10, "ana,dani", "eva,x");
    expect(rivalryMomentForMatch(match, [...history, match], PLAYERS)).toEqual([
      { playerId: "ana", code: "revenge", rivalId: "eva", matches: 4, wins: 1, losses: 3 },
      // Eva dominated Ana and Bea (3-0 each, Ana by name); after 3-1, Bea alone.
      { playerId: "eva", code: "dominance_lost", rivalId: "ana", matches: 4, wins: 3, losses: 1 },
    ]);
  });

  it("has none for a drawn or a live match", () => {
    expect(rivalryMomentForMatch(g(10, "ana,dani", "eva,x", "4-4"), history, PLAYERS)).toEqual([]);
    const live = g(10, "ana,dani", "eva,x", "6-2", { finishedAt: null });
    expect(rivalryMomentForMatch(live, [...history, live], PLAYERS)).toEqual([]);
  });

  it("reads the match as given, so a corrected result replaces the stored one", () => {
    const stored = g(10, "ana,dani", "eva,x", "2-6");
    const corrected = { ...stored, sets: [{ team1Score: 6, team2Score: 2 }], resultsCorrectedAt: "2026-01-11T09:00:00Z" };
    expect(rivalryMomentForMatch(corrected, [...history, stored], PLAYERS)[0]).toMatchObject({ playerId: "ana", code: "revenge" });
  });

  it("ignores matches played after it and the order the matches were read in", () => {
    const match = g(10, "ana,dani", "eva,x");
    const later = times([11, 12, 13, 14], "ana,bea", "eva,x");
    const expected = rivalryMomentForMatch(match, [...history, match], PLAYERS);
    expect(rivalryMomentForMatch(match, [...later, match, ...history].reverse(), PLAYERS)).toEqual(expected);
  });
});

describe("the rivalry moments a match shows", () => {
  const moment = (playerId: string, code: RivalryMoment["code"], rivalId: string): RivalryMoment =>
    ({ playerId, code, rivalId, matches: 3, wins: 0, losses: 3 });
  // In team order, as rivalryMomentForMatch gives them.
  const moments = [
    moment("ana", "dominance_confirmed", "eva"),
    moment("bea", "now_dominates", "dani"),
    moment("dani", "new_nemesis", "bea"),
    moment("eva", "still_nemesis", "ana"),
    moment("carla", "dominance_lost", "x"),
  ];
  const shown = (viewer: string | null, limit = 2) =>
    pickRivalryMoments(moments, viewer, limit).map((m) => `${m.playerId}:${m.code}`);

  it.each<[string, string | null, number, string[]]>([
    ["the biggest changes first, one per pair", null, 5, ["dani:new_nemesis", "carla:dominance_lost", "eva:still_nemesis"]],
    ["at most the limit", null, 2, ["dani:new_nemesis", "carla:dominance_lost"]],
    ["the viewer's own moment first", "ana", 2, ["ana:dominance_confirmed", "dani:new_nemesis"]],
    ["the viewer as rival before others' moments", "x", 2, ["carla:dominance_lost", "dani:new_nemesis"]],
  ])("%s", (_, viewer, limit, expected) => {
    expect(shown(viewer, limit)).toEqual(expected);
  });
});
