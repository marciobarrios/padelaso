import { describe, expect, it } from "vitest";
import {
  AWARD_LABEL,
  awardEvidenceText,
  awardGroups,
  buildHallOfFame,
  championLine,
  awardProgressLines,
  changedAwards,
  correctedAwards,
  correctedWeeks,
  latestVersions,
  parseSeasonParam,
  seasonLinkPath,
  seasonSharePath,
  seasonPodium,
  seasonAwardNotes,
  seasonRecapLine,
  vacantAwardText,
  vacantPlaceNote,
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
  it("names every award as in the design spec", () => {
    expect(AWARD_LABEL.champion).toEqual({ name: "Campeón de la temporada", icon: "🏆" });
    expect(AWARD_LABEL.most_matches.name).toBe("Incombustible");
    expect(AWARD_LABEL.giant_killer.name).toBe("Matagigantes");
    expect(AWARD_LABEL.dream_team.name).toBe("Pareja de oro");
    expect(AWARD_LABEL.unbeaten_week.name).toBe("Semana invicta");
  });

  it("writes the champion line for a champion, co-champions, a leader and nobody", () => {
    expect(championLine(["a"], "closed", nameOf)).toBe("Campeón: Ana");
    expect(championLine(["b", "a"], "closed", nameOf)).toBe("Campeones (empate): Ana y Luis");
    expect(championLine([], "closed", nameOf)).toBe("Sin campeón esta temporada");
    // No champion wording before the season closes.
    expect(championLine(["a"], "closing", nameOf)).toBe("Va primero: Ana");
    expect(championLine(["a", "b"], "closing", nameOf)).toBe("Van primeros: Ana y Luis");
    expect(championLine([], "closing", nameOf)).toBe("Nadie llega aún a 6 partidos para el título");
  });

  it("keeps a podium place below the minimum vacant and promotes nobody", () => {
    const standings = [standing("a", 1, 20), standing("b", 2, 18, 4), standing("c", 3, 15)];
    expect(seasonPodium(standings, [champion("a"), podium("a", 1, 20), podium("c", 3, 15)], nameOf)).toEqual([
      { rank: 1, playerIds: ["a"], points: 20 },
      { rank: 2, playerIds: [], points: null },
      { rank: 3, playerIds: ["c"], points: 15 },
    ]);
  });

  it("shows shared places once, with every holder, alphabetically", () => {
    const standings = [standing("b", 1, 20), standing("a", 1, 20), standing("c", 3, 15)];
    const podiumAwards = [podium("b", 1), podium("a", 1), podium("c", 3, 15)];
    expect(seasonPodium(standings, podiumAwards, nameOf)).toEqual([
      { rank: 1, playerIds: ["a", "b"], points: 20 },
      { rank: 3, playerIds: ["c"], points: 15 },
    ]);
    expect(seasonPodium([], [], nameOf)).toEqual([]);
  });

  it("explains each award with its evidence", () => {
    expect(awardEvidenceText(champion("a", 1, 39), nameOf)).toBe("39 pts · 8 partidos");
    expect(awardEvidenceText({ award: "most_matches", playerId: "a", weekStart: null, evidence: { matches: 52 } }, nameOf))
      .toBe("52 partidos");
    expect(awardEvidenceText({ award: "best_win_rate", playerId: "a", weekStart: null, evidence: { wins: 17, matches: 25 } }, nameOf))
      .toBe("68 % de victorias · 17 de 25");
    expect(awardEvidenceText({ award: "most_improved", playerId: "a", weekStart: null,
      evidence: { gain: 84.4, ratingBefore: 1500.2, ratingAfter: 1584.6, matches: 12 } }, nameOf))
      .toBe("+84,4 de nivel Elo · de 1500 a 1585");
    expect(awardEvidenceText({ award: "on_fire", playerId: "a", weekStart: null,
      evidence: { streak: 5, fromMatchId: "m1", toMatchId: "m5" } }, nameOf)).toBe("5 victorias seguidas");
    expect(awardEvidenceText({ award: "giant_killer", playerId: "a", weekStart: null,
      evidence: { matchId: "m1", expected: 0.2834, teamRating: 1450, opponentRating: 1620 } }, nameOf))
      .toBe("Ganó con un 28 % de opciones");
    expect(awardEvidenceText({ award: "dream_team", playerId: "a", weekStart: null,
      evidence: { partners: [{ partnerId: "b", matches: 8, wins: 6, draws: 0, losses: 2, gameDifference: 20 }] } }, nameOf))
      .toBe("6 victorias en 8 partidos juntos");
    expect(awardEvidenceText({ award: "dream_team", playerId: "a", weekStart: null,
      evidence: { partners: [
        { partnerId: "b", matches: 8, wins: 6, draws: 0, losses: 2, gameDifference: 20 },
        { partnerId: "c", matches: 8, wins: 6, draws: 0, losses: 2, gameDifference: 20 },
      ] } }, nameOf)).toBe("Con Luis: 6 victorias en 8 partidos juntos · Con Marta: 6 victorias en 8 partidos juntos");
    expect(awardEvidenceText({ award: "unbeaten_week", playerId: "a", weekStart: "2026-11-02",
      evidence: { matches: 3 } }, nameOf)).toBe("Semana del 2 de noviembre · 3 de 3 ganados");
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
    const groups = awardGroups(awards, nameOf);
    expect(groups.map((g) => g.award)).toEqual([
      "champion", "podium", "most_improved", "best_win_rate", "on_fire", "giant_killer", "dream_team", "unbeaten_week", "most_matches",
    ]);
    expect(groups.find((g) => g.award === "dream_team")!.holders.map((h) => h.playerIds)).toEqual([["a", "b"]]);
    expect(groups.find((g) => g.award === "most_matches")!.holders.map((h) => h.playerIds)).toEqual([["a"], ["c"]]);
    expect(groups.find((g) => g.award === "on_fire")!.holders).toEqual([]);
  });

  it("explains a vacant award, final or still in play", () => {
    expect(vacantAwardText("best_win_rate", true)).toBe("Desierto: nadie llegó a 15 partidos");
    expect(vacantAwardText("best_win_rate", false)).toBe("Aún nadie: hacen falta 15 partidos");
    expect(vacantAwardText("on_fire", true)).toBe("Desierto: nadie encadenó 4 victorias");
    expect(vacantAwardText("giant_killer", true)).toBe("Desierto: ninguna victoria contra pronóstico");
    expect(vacantAwardText("dream_team", false)).toBe("Aún nadie: hacen falta 5 partidos juntos con alguna victoria");
    expect(vacantPlaceNote(true)).toBe("Desierto: quien ocupa ese puesto no llegó a 6 partidos, y nadie sube en su lugar.");
  });

  it("labels retroactive awards with the date in the group's timezone", () => {
    expect(retroactiveLabel("2026-12-01T23:30:00Z", "Europe/Madrid")).toBe("Otorgado con carácter retroactivo el 2 de diciembre");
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
    const hall = buildHallOfFame(seasons, nameOf);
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

  it("writes the recap line and the viewer's way to the trophies", () => {
    expect(seasonRecapLine(52, 9)).toBe("52 partidos · 9 jugadores");
    expect(seasonRecapLine(1, 1)).toBe("1 partido · 1 jugador");
    expect(awardProgressLines({ matches: 4 }).map((line) => line.text)).toEqual([
      "Campeón de la temporada: llevas 4 de 6 partidos",
      "Mayor subida: llevas 4 de 10 partidos",
      "Mejor porcentaje de victorias: llevas 4 de 15 partidos",
    ]);
    expect(awardProgressLines({ matches: 15 })).toEqual([]);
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

  it("dates what a correction changed and puts the champion's correction on the podium card", () => {
    const notes = seasonAwardNotes([closure, correction], true, "Europe/Madrid");
    expect(notes.correctedNotes.get("champion")).toBe("Corregido el 20 de abril");
    expect(notes.correctedNotes.has("most_matches")).toBe(false);
    expect([...notes.correctedWeekNotes]).toEqual([["2026-02-02", "Corregido el 20 de abril"]]);
    expect(notes.retroactiveNote).toBeNull();
    expect(notes.podiumNotes).toEqual(["Corregido el 20 de abril"]);
  });

  it("labels a backfilled season's trophies as retroactive", () => {
    const notes = seasonAwardNotes([{ ...closure, kind: "retroactive" }], true, "Europe/Madrid");
    expect(notes.retroactiveNote).toBe(retroactiveLabel(closure.takenAt, "Europe/Madrid"));
    expect(notes.podiumNotes).toEqual([notes.retroactiveNote]);
    expect(notes.correctedNotes.size).toBe(0);
  });

  it("has no notes without a final snapshot", () => {
    for (const notes of [seasonAwardNotes([closure, correction], false, "UTC"), seasonAwardNotes([], true, "UTC")]) {
      expect(notes).toEqual({ correctedNotes: new Map(), correctedWeekNotes: new Map(), retroactiveNote: null, podiumNotes: [] });
    }
  });
});
