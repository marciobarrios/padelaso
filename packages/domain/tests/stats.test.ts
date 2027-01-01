import { describe, expect, it } from "vitest";

import {
  calculatePlayerStats,
  filterEventsToMatches,
  getEventLeaderboards,
  getCombosByMatch,
  getEventRecords,
  getGroupResults,
  getMatchCombos,
  getNewCombos,
  getMvpRankings,
  getPairRivalries,
  getPlayerVersusStats,
  matchesInPeriod,
  MIN_MATCHES_FOR_RATE,
  rankUnlockedCombos,
  sortPairStats,
  type FunAwardResult,
  type PairStats,
} from "../src/stats";
import type { Match, MatchSet, StatsEvent, StatsVote } from "../src/types";

const GROUP_ID = "group-1";

function match(
  id: string,
  date: string,
  team1: string[],
  team2: string[],
  sets: MatchSet[],
): Match {
  return {
    id,
    date,
    team1,
    team2,
    sets,
    groupId: GROUP_ID,
    createdAt: date,
  };
}

describe("player statistics", () => {
  it("tracks outcomes and streaks chronologically while leaving ties undecided", () => {
    const matches = [
      match("loss-2", "2026-01-05", ["player", "b"], ["c", "d"], [
        { team1Score: 3, team2Score: 6 },
      ]),
      match("win-1", "2026-01-01", ["player", "b"], ["c", "d"], [
        { team1Score: 6, team2Score: 2 },
      ]),
      match("tie", "2026-01-03", ["player", "b"], ["c", "d"], [
        { team1Score: 6, team2Score: 4 },
        { team1Score: 2, team2Score: 6 },
      ]),
      match("loss-1", "2026-01-04", ["c", "d"], ["player", "b"], [
        { team1Score: 6, team2Score: 4 },
      ]),
      match("win-2", "2026-01-02", ["c", "d"], ["player", "b"], [
        { team1Score: 1, team2Score: 6 },
      ]),
    ];

    expect(calculatePlayerStats("player", matches)).toEqual({
      playerId: "player",
      matches: 5,
      wins: 2,
      losses: 2,
      winRate: 0.4,
      currentStreak: -2,
      bestStreak: 2,
    });
  });
});

describe("stats periods", () => {
  const madrid = "Europe/Madrid";
  const matches = [
    match("q4", "2026-11-15T18:00:00Z", ["a", "b"], ["c", "d"], [{ team1Score: 6, team2Score: 0 }]),
    match("q1", "2026-02-01T18:00:00Z", ["a", "b"], ["c", "d"], [{ team1Score: 6, team2Score: 0 }]),
    // 22:30 UTC on 30 September is 1 October in Madrid, so the quarter follows the group's zone.
    match("q3-utc", "2026-09-30T22:30:00Z", ["a", "b"], ["c", "d"], [{ team1Score: 6, team2Score: 0 }]),
    // 23:30 UTC on New Year's Eve 2025 is 1 January 2026 in Madrid.
    match("nye", "2025-12-31T23:30:00Z", ["a", "b"], ["c", "d"], [{ team1Score: 6, team2Score: 0 }]),
  ];

  it("keeps every match for all, a calendar year, or a season, in the group's time zone", () => {
    expect(matchesInPeriod(matches, "all", madrid).map((m) => m.id)).toEqual(["q4", "q1", "q3-utc", "nye"]);
    expect(matchesInPeriod(matches, "2026", madrid).map((m) => m.id)).toEqual(["q4", "q1", "q3-utc", "nye"]);
    expect(matchesInPeriod(matches, "2025", madrid).map((m) => m.id)).toEqual([]);
    expect(matchesInPeriod(matches, "2026-Q4", madrid).map((m) => m.id)).toEqual(["q4", "q3-utc"]);
    expect(matchesInPeriod(matches, "2026-Q1", madrid).map((m) => m.id)).toEqual(["q1", "nye"]);
    expect(matchesInPeriod(matches, "2026-Q3", madrid).map((m) => m.id)).toEqual([]);
  });
});

describe("group results", () => {
  it("lists players with matches by matches played, keeping the given order on ties, whatever their win rate", () => {
    const matches = [
      match("m1", "2026-01-01", ["a", "b"], ["c", "d"], [{ team1Score: 6, team2Score: 1 }]),
      match("m2", "2026-01-02", ["c", "b"], ["a", "e"], [{ team1Score: 6, team2Score: 1 }]),
      match("m3", "2026-01-03", ["c", "d"], ["b", "e"], [{ team1Score: 6, team2Score: 1 }]),
    ];
    const results = getGroupResults(["a", "b", "c", "d", "e", "idle"], matches);
    // b: 3 matches (2 wins); c: 3 (2 wins); a, d, e: 2 each.
    expect(results.map((s) => s.playerId)).toEqual(["b", "c", "a", "d", "e"]);
    expect(results[0]).toEqual(calculatePlayerStats("b", matches));
  });
});

describe("player versus player", () => {
  const sets = (team1Score: number, team2Score: number) => [{ team1Score, team2Score }];

  it("counts every decided match on opposite teams, whoever the partners were", () => {
    const matches = [
      match("ana-wins", "2026-01-01", ["ana", "x"], ["pedro", "y"], sets(6, 2)),
      match("pedro-wins-as-team1", "2026-01-02", ["pedro", "z"], ["w", "ana"], sets(6, 3)),
      match("ana-wins-as-team2", "2026-01-03", ["pedro", "x"], ["ana", "z"], sets(1, 6)),
      match("tie", "2026-01-04", ["ana", "x"], ["pedro", "y"], [
        { team1Score: 6, team2Score: 2 }, { team1Score: 2, team2Score: 6 },
      ]),
      match("partners", "2026-01-05", ["ana", "pedro"], ["x", "y"], sets(6, 0)),
      match("without-pedro", "2026-01-06", ["ana", "x"], ["y", "z"], sets(6, 0)),
    ];
    expect(getPlayerVersusStats("ana", "pedro", matches)).toEqual({ matches: 3, player1Wins: 2, player2Wins: 1 });
    expect(getPlayerVersusStats("pedro", "ana", matches)).toEqual({ matches: 3, player1Wins: 1, player2Wins: 2 });
  });

  it("is empty when the players never faced each other", () => {
    expect(getPlayerVersusStats("ana", "pedro", [])).toEqual({ matches: 0, player1Wins: 0, player2Wins: 0 });
  });
});

describe("pair ordering", () => {
  const pair = (id: string, matches: number, wins: number): PairStats => ({
    player1Id: id, player2Id: `${id}-partner`, matches, wins, losses: matches - wins,
    winRate: matches > 0 ? wins / matches : 0, currentStreak: 0,
  });
  const pairs = [pair("busy", 10, 5), pair("lucky", 1, 1), pair("good", 4, 3), pair("great", 3, 3), pair("solid", 8, 6)];

  it("orders by matches played, then win rate", () => {
    expect(sortPairStats(pairs, "matches").map((p) => p.player1Id)).toEqual(["busy", "solid", "good", "great", "lucky"]);
  });

  it(`orders by win rate among pairs with at least ${MIN_MATCHES_FOR_RATE} matches, then by matches`, () => {
    const byRate = sortPairStats([...pairs, pair("also-solid", 4, 3)], "winRate");
    expect(byRate.map((p) => p.player1Id)).toEqual(["great", "solid", "good", "also-solid", "busy"]);
  });

  it("does not reorder its input", () => {
    const input = [...pairs];
    sortPairStats(input, "winRate");
    expect(input).toEqual(pairs);
  });
});

describe("pair rivalries", () => {
  it("lists a pair's rivals from its side, in either player order", () => {
    const won = [{ team1Score: 6, team2Score: 1 }];
    const matches = [
      match("m1", "2026-01-01", ["a", "b"], ["c", "d"], won),
      match("m2", "2026-01-02", ["d", "c"], ["b", "a"], won),
      match("m3", "2026-01-03", ["c", "d"], ["a", "b"], won),
      match("m4", "2026-01-04", ["b", "a"], ["e", "f"], won),
      match("other", "2026-01-05", ["a", "c"], ["b", "d"], won),
    ];
    const rivals = [
      { opponents: ["c", "d"], matches: 3, wins: 1, losses: 2 },
      { opponents: ["e", "f"], matches: 1, wins: 1, losses: 0 },
    ];
    expect(getPairRivalries("b", "a", matches)).toEqual(rivals);
    expect(getPairRivalries("a", "b", matches)).toEqual(rivals);
    expect(getPairRivalries("a", "e", matches)).toEqual([]);
  });
});

describe("event and MVP stats from stats-only rows", () => {
  // Only what get_group_event_stats returns: no IDs, timestamps or voters.
  const matches = [
    match("m1", "2026-11-01T19:00:00Z", ["ana", "pablo"], ["lucia", "marta"], [{ team1Score: 6, team2Score: 3 }]),
    match("m2", "2026-11-08T19:00:00Z", ["ana", "lucia"], ["pablo", "marta"], [{ team1Score: 6, team2Score: 4 }]),
  ];
  const events: StatsEvent[] = [
    { matchId: "m1", playerId: "ana", type: "vibora" },
    { matchId: "m2", playerId: "ana", type: "vibora" },
    { matchId: "m2", playerId: "ana", type: "vibora" },
    { matchId: "m2", playerId: "pablo", type: "ace" },
  ];

  it("keeps only the events of the given matches", () => {
    expect(filterEventsToMatches(events, [matches[0]])).toEqual([events[0]]);
  });

  it("ranks event leaderboards", () => {
    expect(getEventLeaderboards(events, matches)).toEqual([
      {
        type: "vibora",
        totalCount: 3,
        entries: [{ playerId: "ana", count: 3, matchesPlayed: 2, perMatch: 1.5, eligible: false }],
      },
      {
        type: "ace",
        totalCount: 1,
        entries: [{ playerId: "pablo", count: 1, matchesPlayed: 2, perMatch: 0.5, eligible: false }],
      },
    ]);
  });

  it("finds the most of each event in one match", () => {
    expect(getEventRecords(events, matches).get("vibora")).toEqual({
      type: "vibora", playerId: "ana", count: 2, matchId: "m2", date: "2026-11-08T19:00:00Z",
    });
  });

  it("counts only MVP votes in the MVP ranking, not play-of-the-match votes", () => {
    const votes: StatsVote[] = [
      { matchId: "m1", voteType: "mvp", votedForPlayerId: "ana" },
      { matchId: "m1", voteType: "jugada_del_partido", votedForPlayerId: "pablo" },
      { matchId: "m2", voteType: "mvp", votedForPlayerId: "ana" },
      { matchId: "m2", voteType: "mvp", votedForPlayerId: "lucia" },
      { matchId: "m2", voteType: "jugada_del_partido", votedForPlayerId: "pablo" },
      { matchId: "m2", voteType: "jugada_del_partido", votedForPlayerId: "marta" },
    ];
    expect(getMvpRankings(votes)).toEqual([
      { playerId: "ana", count: 2 },
      { playerId: "lucia", count: 1 },
    ]);
  });
});

describe("match combos", () => {
  const ace = (matchId: string, playerId: string) => ({ matchId, playerId, type: "ace" });
  const ids = (combos: ReturnType<typeof getMatchCombos>) => combos.map((c) => `${c.award.id}:${c.playerId}`);

  it("counts a combo once per player and match, and only celebrates what a change newly unlocked", () => {
    // Four aces in one match: Francotirador (two aces) once, not twice.
    const before = getMatchCombos([ace("m1", "ana"), ace("m1", "ana"), ace("m1", "ana"), ace("m1", "ana")]);
    expect(ids(before)).toEqual(["francotirador:ana"]);

    // Bruno's second ace unlocks his; Ana's, already there, isn't new.
    const after = getMatchCombos([...Array(4)].map(() => ace("m1", "ana")).concat(ace("m1", "bruno"), ace("m1", "bruno")));
    expect(ids(getNewCombos(before, after))).toEqual(["francotirador:bruno"]);
    expect(getNewCombos(after, before)).toEqual([]);

    // Events of different matches never add up to a combo.
    expect([...getCombosByMatch([ace("m1", "ana"), ace("m2", "ana"), ace("m3", "ana"), ace("m3", "ana")]).keys()]).toEqual(["m3"]);
  });

  it("ranks the season's combos by the top player's count, then by how often the group did it", () => {
    const award = (id: string, ...counts: number[]) =>
      ({ id, leaders: counts.map((count, i) => ({ playerId: `p${i}`, count })) }) as FunAwardResult;
    const ranked = rankUnlockedCombos([award("muro", 1), award("none"), award("francotirador", 1, 1), award("sniper", 2)]);
    expect(ranked.map((a) => a.id)).toEqual(["sniper", "francotirador", "muro"]);
  });
});
