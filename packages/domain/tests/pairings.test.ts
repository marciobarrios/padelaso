import { describe, expect, it } from "vitest";

import { ELO_INITIAL_RATING, computeGroupElo, expectedScore, ratingsBefore, type EloMatch, type PlayerRating } from "../src/elo";
import { suggestPairings } from "../src/pairings";

const rated = (playerId: string, rating: number, matches = 20): PlayerRating => ({
  playerId,
  rating,
  matches,
  provisional: matches < 10,
  lastMatchId: "m0",
});

const teams = (option: { team1: string[]; team2: string[] }) => `${option.team1.join("+")} v ${option.team2.join("+")}`;

describe("suggestPairings", () => {
  it("lists the three possible pairings, each once, with the lowest id always in team 1", () => {
    const { options } = suggestPairings(["d", "b", "a", "c"], []);
    expect(options.map(teams).sort()).toEqual(["a+b v c+d", "a+c v b+d", "a+d v b+c"]);
  });

  it("suggests the pairing with the smallest gap between team ratings", () => {
    const ratings = [rated("a", 1700), rated("b", 1600), rated("c", 1500), rated("d", 1400)];
    const { options, suggested } = suggestPairings(["a", "b", "c", "d"], ratings);
    // a+d (1550) v b+c (1550) is even; a+c (1600) v b+d (1500); a+b (1650) v c+d (1450).
    expect(options.map(teams)).toEqual(["a+d v b+c", "a+c v b+d", "a+b v c+d"]);
    expect(suggested).toBe(options[0]);
    expect(options.map((option) => option.gap)).toEqual([0, 100, 200]);
  });

  it("gives each team's chance to win from the team mean ratings", () => {
    const ratings = [rated("a", 1700), rated("b", 1600), rated("c", 1500), rated("d", 1400)];
    const { options } = suggestPairings(["a", "b", "c", "d"], ratings);
    const lopsided = options.find((option) => teams(option) === "a+b v c+d")!;
    expect(lopsided.team1Rating).toBe(1650);
    expect(lopsided.team2Rating).toBe(1450);
    expect(lopsided.team1WinProbability).toBeCloseTo(expectedScore(1650, 1450), 4);
    expect(lopsided.team1WinProbability + lopsided.team2WinProbability).toBeCloseTo(1, 10);
    expect(options[0].team1WinProbability).toBe(0.5);
  });

  it("does not depend on the order the players were picked in", () => {
    const ratings = [rated("a", 1530), rated("b", 1610), rated("c", 1480), rated("d", 1555)];
    const first = suggestPairings(["a", "b", "c", "d"], ratings);
    for (const order of [["d", "c", "b", "a"], ["b", "d", "a", "c"], ["c", "a", "d", "b"]]) {
      expect(suggestPairings(order, [...ratings].reverse())).toEqual(first);
    }
  });

  it("breaks equal gaps by pairing order, so equal ratings always give the same suggestion", () => {
    const ratings = ["a", "b", "c", "d"].map((id) => rated(id, 1500));
    const { options, suggested } = suggestPairings(["c", "a", "d", "b"], ratings);
    expect(options.map(teams)).toEqual(["a+b v c+d", "a+c v b+d", "a+d v b+c"]);
    expect(teams(suggested)).toBe("a+b v c+d");
    expect(options.every((option) => option.team1WinProbability === 0.5)).toBe(true);
  });

  it("rates players without eligible matches at the starting level and marks them as new", () => {
    const { players, options, uncertain } = suggestPairings(["a", "b", "c", "d"], [rated("a", 1600), rated("b", 1600), rated("c", 1600)]);
    expect(players.find((player) => player.playerId === "d")).toEqual({
      playerId: "d",
      rating: ELO_INITIAL_RATING,
      matches: 0,
      provisional: true,
      unrated: true,
    });
    expect(uncertain).toBe(true);
    expect(options.find((option) => teams(option) === "a+b v c+d")!.team2Rating).toBe(1550);
  });

  it("marks players still calibrating and flags the estimate as uncertain", () => {
    const ratings = [rated("a", 1600), rated("b", 1500), rated("c", 1550, 4), rated("d", 1450)];
    const { players, uncertain } = suggestPairings(["a", "b", "c", "d"], ratings);
    expect(players.find((player) => player.playerId === "c")).toMatchObject({ matches: 4, provisional: true, unrated: false });
    expect(players.filter((player) => player.provisional).map((player) => player.playerId)).toEqual(["c"]);
    expect(uncertain).toBe(true);
  });

  it("is certain only when all four players have finished calibrating", () => {
    const ratings = ["a", "b", "c", "d"].map((id, i) => rated(id, 1500 + i * 10));
    expect(suggestPairings(["a", "b", "c", "d"], ratings).uncertain).toBe(false);
  });

  it("ignores ratings of players who are not in the match", () => {
    const ratings = [rated("a", 1500), rated("b", 1500), rated("c", 1500), rated("d", 1500), rated("z", 2400)];
    const { players } = suggestPairings(["a", "b", "c", "d"], ratings);
    expect(players.map((player) => player.playerId)).toEqual(["a", "b", "c", "d"]);
  });

  it("needs four different players", () => {
    expect(() => suggestPairings(["a", "b", "c"], [])).toThrow();
    expect(() => suggestPairings(["a", "b", "c", "c"], [])).toThrow();
  });
});

describe("ratingsBefore", () => {
  const match = (id: string, date: string, team1: string, team2: string, score: [number, number]): EloMatch => ({
    id,
    groupId: "g",
    date,
    createdAt: date,
    team1: team1.split(","),
    team2: team2.split(","),
    sets: [{ team1Score: score[0], team2Score: score[1] }],
  });
  const elo = computeGroupElo("g", [
    match("m1", "2026-11-01T10:00:00.000Z", "a,b", "c,d", [6, 2]),
    match("m2", "2026-11-08T10:00:00.000Z", "a,c", "b,d", [6, 3]),
    match("m3", "2026-11-15T10:00:00.000Z", "a,d", "b,c", [6, 4]),
  ]);

  it("uses only matches played before the cut-off", () => {
    const before = ratingsBefore(elo.events, "2026-11-08T10:00:00.000Z");
    const afterFirst = computeGroupElo("g", [match("m1", "2026-11-01T10:00:00.000Z", "a,b", "c,d", [6, 2])]);
    expect(before).toEqual(afterFirst.ratings);
  });

  it("equals the current table when every match is in the past", () => {
    expect(ratingsBefore(elo.events, "2026-12-01T00:00:00.000Z")).toEqual(elo.ratings);
  });

  it("is empty before the first match", () => {
    expect(ratingsBefore(elo.events, "2026-10-01T00:00:00.000Z")).toEqual([]);
  });
});
