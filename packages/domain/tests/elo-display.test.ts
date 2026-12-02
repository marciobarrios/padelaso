import { describe, expect, it } from "vitest";

import { computeGroupElo, type EloMatch } from "../src/elo";
import { getEligibleMatchResult } from "../src/matches";
import {
  ELO_COPY,
  describeEloChange,
  eloTrendCoords,
  eloTrendPeriods,
  eloChangeLabel,
  eloLeaderboard,
  formatEloChange,
  getEloTrend,
  getMatchRatingSummary,
  highestElo,
  liveMatchNote,
  matchRatingView,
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

  it("signs changes with a real minus and spells them out for screen readers", () => {
    expect(formatEloChange(11)).toBe("+11");
    expect(formatEloChange(-22)).toBe("−22");
    expect(formatEloChange(0)).toBe("0");
    expect(eloChangeLabel(11)).toBe("Variación de Elo: más 11");
    expect(eloChangeLabel(-8)).toBe("Variación de Elo: menos 8");
    expect(eloChangeLabel(0)).toBe("Variación de Elo: sin cambios");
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

  it("explains each team's change from what was expected before the match", () => {
    const history = Array.from({ length: 12 }, (_, i) => m(day(i), "a,b", "c,d", "6-1"));
    const upset = m(day(30), "c,d", "a,b", "6-4");
    const elo = computeGroupElo(GROUP, [...history, upset]);
    const summary = getMatchRatingSummary(elo.events, upset.id)!;
    const [winners, losers] = summary.teams;
    expect(winners.expected).toBeLessThan(0.5);
    expect(winners.reason).toBe("upset_win");
    expect(losers.reason).toBe("upset_loss");
    expect(describeEloChange(winners.reason)).toMatch(/más nivel Elo/);
    expect(summary.anyProvisional).toBe(false);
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

  it("summarises the trend in words", () => {
    const trend = getEloTrend(history, { last: 20 })!;
    expect(trend.summary("Ana")).toBe(
      `Nivel Elo de Ana: de ${shownElo(trend.points[0])} a ${shownElo(trend.points.at(-1)!)} en los últimos 20 partidos` +
        ` (mínimo ${shownElo(Math.min(...trend.points))}, máximo ${shownElo(Math.max(...trend.points))})`,
    );
    const one = getEloTrend(history.slice(0, 1), {})!;
    expect(one.summary("Ana")).toMatch(/en 1 partido \(/);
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

  it("offers the season period only with seasons on", () => {
    const on = eloTrendPeriods({ seasonsEnabled: true, season: "2026-Q4", timeZone: "Europe/Madrid" });
    expect(on.map(({ label }) => label)).toEqual(["Últimos 20", "T4 2026", "Todo"]);
    expect(on[1].window).toEqual({ season: "2026-Q4", timeZone: "Europe/Madrid" });
    const off = eloTrendPeriods({ seasonsEnabled: false, season: "2026-Q4", timeZone: "Europe/Madrid" });
    expect(off.map(({ value }) => value)).toEqual(["recent", "all"]);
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

describe("liveMatchNote", () => {
  const scored = [{ team1Score: 6, team2Score: 4 }];
  const unscored = [{ team1Score: 0, team2Score: 0 }];

  it("mentions the season only when the group has seasons on", () => {
    expect(liveMatchNote(true, scored)).toBe("Cuenta para la temporada y el nivel Elo cuando lo finalices.");
    expect(liveMatchNote(false, scored)).toBe("Cuenta para el nivel Elo cuando lo finalices.");
  });

  it("warns that a match with no set scored won't count, as eligibility says", () => {
    for (const sets of [[], unscored]) {
      expect(liveMatchNote(true, sets)).toBe(
        "Aún no tiene resultado: si lo finalizas así, no contará para la temporada y el nivel Elo.",
      );
      expect(liveMatchNote(false, sets)).toBe("Aún no tiene resultado: si lo finalizas así, no contará para el nivel Elo.");
      expect(getEligibleMatchResult({ team1: ["a", "b"], team2: ["c", "d"], sets, finishedAt: "2026-12-02T18:00:00Z" })).toBeNull();
    }
  });
});

describe("matchRatingView", () => {
  const name = (id: string) => ({ a: "Ana", b: "Bea", c: "Carlos", d: "Dani", e: "Eva" })[id] ?? "Jugador eliminado";

  it("orders the rows by roster and explains each team's move from the forecast", () => {
    const history = Array.from({ length: 12 }, (_, i) => m(day(i), "a,b", "c,d", "6-1"));
    const upset = m(day(30), "d,c", "b,a", "6-4");
    const elo = computeGroupElo(GROUP, [...history, upset]);
    const summary = getMatchRatingSummary(elo.events, upset.id)!;
    const view = matchRatingView(summary, upset, name, true);
    expect(view.title).toBe("Puntos y nivel Elo");
    expect(view.changes.map((c) => c.playerId)).toEqual(["d", "c", "b", "a"]);
    expect(view.explanation.kind).toBe("forecast");
    if (view.explanation.kind !== "forecast") return;
    expect(view.explanation.teams.map((t) => [t.name, t.reason])).toEqual([
      ["Dani y Carlos", describeEloChange("upset_win")],
      ["Bea y Ana", describeEloChange("upset_loss")],
    ]);
    const [winners, losers] = summary.teams;
    expect(view.explanation.expected).toBe(
      `Resultado esperado antes del partido: Dani y Carlos ${Math.round(winners.expected * 100)} % · ` +
        `Bea y Ana ${Math.round(losers.expected * 100)} %. ${ELO_COPY.expected}`,
    );
    expect(view.footer).toBe(
      "Los puntos de temporada premian jugar: siempre suman. El nivel Elo estima cómo juegas: sube o baja según el resultado.",
    );
  });

  it("drops the forecast while someone calibrates and names who moved more", () => {
    const history = Array.from({ length: 10 }, (_, i) => m(day(i), "a,b", "c,d", i % 2 ? "6-4" : "4-6"));
    const mixed = m(day(20), "a,e", "c,d", "6-2");
    const elo = computeGroupElo(GROUP, [...history, mixed]);
    const view = matchRatingView(getMatchRatingSummary(elo.events, mixed.id)!, mixed, name, false);
    expect(view.title).toBe("Nivel Elo");
    expect(view.explanation).toEqual({
      kind: "provisional",
      intro: ELO_COPY.noForecast,
      notes: [{ playerId: "e", text: "Variación mayor: Eva está en calibración." }],
    });
    expect(view.footer).toBe("El nivel Elo estima cómo juegas: sube o baja según el resultado.");
  });
});
