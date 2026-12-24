import { describe, expect, it } from "vitest";
import {
  awardGroups,
  buildHallOfFame,
  changedAwards,
  correctedAwards,
  correctedWeeks,
  latestVersions,
  parseSeasonParam,
  seasonLinkPath,
  seasonSharePath,
  seasonPodium,
  seasonAwardNotes,
} from "../src/season-recap";
import { retroactiveLabel } from "../src/season-copy";
import type { SeasonAward } from "../src/season-awards";
import type { SeasonStanding } from "../src/seasons";

const names: Record<string, string> = { a: "Ana", b: "Luis", c: "Marta", d: "Pablo" };
const nameOf = (id: string) => names[id] ?? "Jugador eliminado";

const standing = (playerId: string, rank: number, points: number, matches = 8): SeasonStanding => ({
  playerId, rank, points, matches, wins: 0, draws: 0, losses: 0, gamesFor: 0, gamesAgainst: 0, gameDifference: 0,
});
const champion = (playerId: string, rank = 1, points = 20): SeasonAward =>
  ({ award: "champion", playerId, weekStart: null, evidence: { rank, points, matches: 8 } });
const podium = (playerId: string, rank: number, points = 20): SeasonAward =>
  ({ award: "podium", playerId, weekStart: null, evidence: { rank, points, matches: 8 } });

describe("season recap", () => {
  it("keeps a podium place below the minimum vacant and promotes nobody", () => {
    const standings = [standing("a", 1, 20), standing("b", 2, 18, 4), standing("c", 3, 15)];
    expect(seasonPodium(standings, [champion("a"), podium("a", 1, 20), podium("c", 3, 15)], nameOf, "es")).toEqual([
      { rank: 1, playerIds: ["a"], points: 20 },
      { rank: 2, playerIds: [], points: null },
      { rank: 3, playerIds: ["c"], points: 15 },
    ]);
  });

  it("shows shared places once, with every holder, alphabetically", () => {
    const standings = [standing("b", 1, 20), standing("a", 1, 20), standing("c", 3, 15)];
    const podiumAwards = [podium("b", 1), podium("a", 1), podium("c", 3, 15)];
    expect(seasonPodium(standings, podiumAwards, nameOf, "es")).toEqual([
      { rank: 1, playerIds: ["a", "b"], points: 20 },
      { rank: 3, playerIds: ["c"], points: 15 },
    ]);
    expect(seasonPodium([], [], nameOf, "es")).toEqual([]);
  });

  it("groups holders by award and lists a Dream Team pair once", () => {
    const awards: SeasonAward[] = [
      champion("a"), podium("a", 1),
      { award: "dream_team", playerId: "a", weekStart: null,
        evidence: { partners: [{ partnerId: "b", matches: 8, wins: 6, draws: 0, losses: 2, gameDifference: 20 }] } },
      { award: "dream_team", playerId: "b", weekStart: null,
        evidence: { partners: [{ partnerId: "a", matches: 8, wins: 6, draws: 0, losses: 2, gameDifference: 20 }] } },
      { award: "most_matches", playerId: "c", weekStart: null, evidence: { matches: 9 } },
      { award: "most_matches", playerId: "a", weekStart: null, evidence: { matches: 9 } },
    ];
    const groups = awardGroups(awards, nameOf, "es");
    expect(groups.map((g) => g.award)).toEqual([
      "champion", "podium", "most_improved", "best_win_rate", "on_fire", "giant_killer", "dream_team", "unbeaten_week", "most_matches",
    ]);
    expect(groups.find((g) => g.award === "dream_team")!.holders.map((h) => h.playerIds)).toEqual([["a", "b"]]);
    expect(groups.find((g) => g.award === "most_matches")!.holders.map((h) => h.playerIds)).toEqual([["a"], ["c"]]);
    expect(groups.find((g) => g.award === "on_fire")!.holders).toEqual([]);
    // The challenge award is listed as vacant only in a season that has a challenge.
    expect(awardGroups(awards, nameOf, "es", true).at(-1)).toEqual({ award: "challenge_met", holders: [] });
    const met = (playerId: string): SeasonAward => ({ award: "challenge_met", playerId, weekStart: null, evidence: { matches: 2, goal: 6 } });
    expect(awardGroups([met("a"), met("b"), met("c")], nameOf, "es").at(-1)!.holders).toEqual([{ playerIds: ["a", "b", "c"], award: met("a") }]);
  });

  it("finds the awards whose holders a correction changed", () => {
    const before = [champion("a"), podium("a", 1), podium("b", 2)];
    const after = [champion("a"), champion("b"), podium("a", 1), podium("b", 1)];
    expect([...changedAwards(before, after)]).toEqual(["champion", "podium"]);
    expect([...changedAwards(before, before)]).toEqual([]);
    // Same players, other places or other partners: still a change.
    expect([...changedAwards([podium("a", 2), podium("b", 3)], [podium("a", 3), podium("b", 2)])]).toEqual(["podium"]);
    const pair = (playerId: string, partnerId: string) => ({
      award: "dream_team", playerId, weekStart: null,
      evidence: { partners: [{ partnerId, matches: 5, wins: 4, draws: 0, losses: 1, gameDifference: 6 }] },
    }) as SeasonAward;
    expect([...changedAwards(
      [pair("a", "b"), pair("b", "a"), pair("c", "d"), pair("d", "c")],
      [pair("a", "c"), pair("c", "a"), pair("b", "d"), pair("d", "b")],
    )]).toEqual(["dream_team"]);
    // Evidence alone (points) is not a change of holder.
    expect([...changedAwards([podium("a", 1, 20)], [podium("a", 1, 23)])]).toEqual([]);
  });

  it("dates each corrected award by the version that last changed it", () => {
    const most = (playerId: string) => ({ award: "most_matches", playerId, weekStart: null, evidence: { matches: 9 } }) as SeasonAward;
    const v1 = { awards: [champion("a"), most("a")], takenAt: "2026-04-08T00:00:00Z" };
    const v2 = { awards: [champion("b"), most("a")], takenAt: "2026-05-01T00:00:00Z" };
    const v3 = { awards: [champion("b"), most("c")], takenAt: "2026-06-01T00:00:00Z" };
    const v4 = { awards: [champion("b"), most("a")], takenAt: "2026-07-01T00:00:00Z" };
    expect(correctedAwards([v1])).toEqual(new Map());
    expect(correctedAwards([v1, v2, v3])).toEqual(new Map([["champion", v2.takenAt], ["most_matches", v3.takenAt]]));
    // Back to the original holder is a correction too, dated then.
    expect(correctedAwards([v1, v2, v3, v4])).toEqual(new Map([["champion", v2.takenAt], ["most_matches", v4.takenAt]]));
  });

  it("dates each corrected unbeaten week on its own", () => {
    const week = (playerId: string, weekStart: string) =>
      ({ award: "unbeaten_week", playerId, weekStart, evidence: { matches: 3 } }) as SeasonAward;
    const v1 = { awards: [week("a", "2026-01-05"), week("b", "2026-02-02")], takenAt: "2026-04-08T00:00:00Z" };
    const v2 = { awards: [week("a", "2026-01-05"), week("c", "2026-02-02")], takenAt: "2026-05-01T00:00:00Z" };
    const v3 = { awards: [week("c", "2026-02-02"), week("d", "2026-03-02")], takenAt: "2026-06-01T00:00:00Z" };
    expect(correctedWeeks([v1])).toEqual(new Map());
    expect(correctedWeeks([v1, v2, v3])).toEqual(new Map([
      ["2026-02-02", v2.takenAt], ["2026-01-05", v3.takenAt], ["2026-03-02", v3.takenAt],
    ]));
  });

  it("ranks the Hall of Fame by titles, then trophies, then name", () => {
    const seasons = [
      { season: "2026-Q1", awards: [champion("c"), podium("c", 1), podium("a", 2), podium("b", 3),
        { award: "most_matches", playerId: "b", weekStart: null, evidence: { matches: 9 } } as SeasonAward] },
      { season: "2026-Q2", awards: [champion("a"), champion("c"), podium("a", 1), podium("c", 1),
        { award: "unbeaten_week", playerId: "d", weekStart: "2026-05-04", evidence: { matches: 3 } } as SeasonAward,
        { award: "unbeaten_week", playerId: "d", weekStart: "2026-05-11", evidence: { matches: 3 } } as SeasonAward] },
      { season: "2026-Q3", awards: [] },
    ];
    const hall = buildHallOfFame(seasons, nameOf, "es");
    expect(hall.map((e) => [nameOf(e.playerId), e.titles, e.trophies])).toEqual([
      ["Marta", 2, 2], ["Ana", 1, 2], ["Luis", 0, 2], ["Pablo", 0, 2],
    ]);
    expect(hall[3].counts).toEqual({ unbeaten_week: 2 });
  });

  it("builds a share link that names only the group id and the season, and reads it back", () => {
    expect(seasonLinkPath("g-1", "2026-Q3")).toBe("/stats?grupo=g-1&temporada=2026-Q3");
    expect(seasonSharePath("g-1", "2026-Q3")).toBe("/temporada?grupo=g-1&temporada=2026-Q3");
    expect(parseSeasonParam("2026-Q3")).toBe("2026-Q3");
    expect(parseSeasonParam("2026-Q5")).toBeNull();
    expect(parseSeasonParam("<script>")).toBeNull();
    expect(parseSeasonParam(undefined)).toBeNull();
  });

  it("takes each season's latest snapshot version, newest season first", () => {
    const versions = [
      { season: "2026-Q1", version: 1 }, { season: "2026-Q1", version: 2 }, { season: "2026-Q2", version: 1 },
    ];
    expect(latestVersions(versions)).toEqual([{ season: "2026-Q2", version: 1 }, { season: "2026-Q1", version: 2 }]);
  });
});

describe("season award notes (seasonAwardNotes)", () => {
  const week = (playerId: string, weekStart: string) =>
    ({ award: "unbeaten_week", playerId, weekStart, evidence: { matches: 3 } }) as SeasonAward;
  const closure = { kind: "closure", takenAt: "2026-04-08T00:00:00Z", awards: [champion("a"), podium("a", 1), week("b", "2026-02-02")] };
  const correction = { kind: "correction", takenAt: "2026-04-20T10:00:00Z", awards: [champion("b"), podium("b", 1), week("c", "2026-02-02")] };

  it("has no notes without a final snapshot", () => {
    for (const notes of [seasonAwardNotes([closure, correction], false, "UTC", "es"), seasonAwardNotes([], true, "UTC", "es")]) {
      expect(notes).toEqual({ correctedNotes: new Map(), correctedWeekNotes: new Map(), retroactiveNote: null, podiumNotes: [] });
    }
  });
});
