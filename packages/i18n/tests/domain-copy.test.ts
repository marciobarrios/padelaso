// The domain's Spanish copy tests from before MAR-318, unchanged: the domain
// now returns messages, and these check the text the catalog writes for them.
// `expect` writes every message in the value before comparing it.

import { describe, expect as vitestExpect, it } from "vitest";

import { computeGroupElo, type EloMatch } from "@padelaso/domain/elo";
import { getEligibleMatchResult } from "@padelaso/domain/matches";
import * as copy from "@padelaso/domain/season-copy";
import * as recap from "@padelaso/domain/season-recap";
import {
  describeEloChange as describeEloChangeMessage,
  eloChangeLabel,
  eloTrendPeriods,
  formatEloChange,
  getEloTrend,
  getMatchRatingSummary,
  liveMatchNote,
  matchRatingView,
  shownElo,
} from "@padelaso/domain/elo-display";
import { inviteShareText, memberCountLabel } from "@padelaso/domain/invites";
import * as wrapped from "@padelaso/domain/wrapped";
import type { SeasonAward } from "@padelaso/domain/season-awards";
import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import type { SeasonStanding } from "@padelaso/domain/seasons";
import { t, write } from "./spanish";

const expect = ((value: unknown, message?: string) => vitestExpect(write(value), message)) as typeof vitestExpect;

const es = "es";
const ELO_COPY = { expected: t("elo.expected"), noForecast: t("elo.noForecast") };
const { formatSigned, daysLeft, nextPositionText, rankMovementCopy, seasonPickerLabel, standingRecordLine, standingsHeading, timeZoneLabel } = copy;
const { AWARD_LABEL, awardProgressLines, seasonRecapLine, vacantAwardText, vacantPlaceNote } = recap;
const describeEloChange = (...args: Parameters<typeof describeEloChangeMessage>) => write(describeEloChangeMessage(...args));
const graceBanner = (season: GroupSeason) => copy.graceBanner(season, es);
const correctedLabel = (season: Pick<GroupSeason, "correctedAt" | "timezone">) => copy.correctedLabel(season, es);
const retroactiveLabel = (instant: string, timeZone: string) => write(copy.retroactiveLabel(instant, timeZone, es));
const championLine = (...args: Parameters<typeof recap.championLine> extends [...infer A, string] ? A : never) =>
  recap.championLine(...args, es);
const awardEvidenceText = (award: SeasonAward, nameOf: (id: string) => string) => recap.awardEvidenceText(award, nameOf, es);
const seasonAwardNotes = (versions: Parameters<typeof recap.seasonAwardNotes>[0], final: boolean, timeZone: string) =>
  recap.seasonAwardNotes(versions, final, timeZone, es);

describe("elo-display", () => {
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
    it("signs changes with a real minus and spells them out for screen readers", () => {
      expect(formatEloChange(11)).toBe("+11");
      expect(formatEloChange(-22)).toBe("−22");
      expect(formatEloChange(0)).toBe("0");
      expect(eloChangeLabel(11)).toBe("Variación de Elo: más 11");
      expect(eloChangeLabel(-8)).toBe("Variación de Elo: menos 8");
      expect(eloChangeLabel(0)).toBe("Variación de Elo: sin cambios");
    });
  });

  describe("getMatchRatingSummary", () => {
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

    it("offers the season period only with seasons on", () => {
      const on = eloTrendPeriods({ seasonsEnabled: true, season: "2026-Q4", timeZone: "Europe/Madrid" });
      expect(on.map(({ label }) => label)).toEqual(["Últimos 20", "T4 2026", "Todo"]);
      expect(on[1].window).toEqual({ season: "2026-Q4", timeZone: "Europe/Madrid" });
      const off = eloTrendPeriods({ seasonsEnabled: false, season: "2026-Q4", timeZone: "Europe/Madrid" });
      expect(off.map(({ value }) => value)).toEqual(["recent", "all"]);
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
});

describe("invites", () => {


  describe("inviteShareText", () => {
    it("names the group and its emoji", () => {
      expect(inviteShareText({ name: "Los del jueves", emoji: "🎾" })).toBe(
        "¡Únete a Los del jueves 🎾 en Padelaso para apuntar nuestros partidos!",
      );
    });
  });

  describe("memberCountLabel", () => {
    it("agrees in number", () => {
      expect(memberCountLabel(1)).toBe("1 miembro");
      expect(memberCountLabel(0)).toBe("0 miembros");
      expect(memberCountLabel(6)).toBe("6 miembros");
    });
  });
});

describe("season-copy", () => {
  const names: Record<string, string> = { a: "Ana", b: "Luis", c: "Marta" };
  const nameOf = (id: string) => names[id];

  describe("season copy", () => {
    it("writes every next-position hint as in the design spec", () => {
      expect(nextPositionText({ kind: "leader" }, nameOf)).toBe("Vas primero");
      expect(nextPositionText({ kind: "tied", playerIds: ["b"], rank: 1 }, nameOf)).toBe("Empatado con Luis en cabeza");
      expect(nextPositionText({ kind: "tied", playerIds: ["b", "c"], rank: 4 }, nameOf)).toBe("Empatado con 2 jugadores");
      expect(nextPositionText({ kind: "tiebreak", playerIds: ["a", "b"], rank: 2 }, nameOf))
        .toBe("Mismos puntos que Ana y Luis: decide el desempate");
      expect(nextPositionText({ kind: "gap", points: 2, rank: 3 }, nameOf)).toBe("A 2 pts del 3.º puesto");
    });

    it("names the last day of the grace period in the group's timezone", () => {
      const season = { year: 2026, quarter: 4, timezone: "Europe/Madrid", closesAt: "2027-01-07T23:00:00Z" } as GroupSeason;
      expect(graceBanner(season)).toBe(
        "La temporada T4 2026 está en cierre hasta el 7 de enero. Los partidos de esas fechas que se registren ahora todavía cuentan.",
      );
    });

    it("labels a corrected season with the correction date in the group's timezone", () => {
      expect(correctedLabel({ correctedAt: "2027-02-02T23:30:00Z", timezone: "Europe/Madrid" })).toBe("Corregido el 3 de febrero");
      expect(correctedLabel({ correctedAt: null, timezone: "Europe/Madrid" })).toBeNull();
    });

    it("names time zones in Spanish", () => {
      expect(timeZoneLabel("Europe/Madrid")).toBe("Europa/Madrid");
      expect(timeZoneLabel("America/Argentina/Buenos_Aires")).toBe("América/Argentina/Buenos Aires");
    });
  });

  describe("standings row copy", () => {
    it("writes movement for sighted and screen reader users, and nothing when unmoved or new", () => {
      expect(rankMovementCopy(2)).toEqual({ text: "▲2", spoken: "Sube 2 puestos en la última jornada", up: true });
      expect(rankMovementCopy(-1)).toEqual({ text: "▼1", spoken: "Baja 1 puesto en la última jornada", up: false });
      expect(rankMovementCopy(0)).toBeNull();
      expect(rankMovementCopy(null)).toBeNull();
      expect(rankMovementCopy(undefined)).toBeNull();
    });

    it("writes the record line, with the Elo level only when rated", () => {
      const standing = { wins: 3, draws: 1, losses: 0, matches: 4, gameDifference: -5 };
      expect(standingRecordLine(standing)).toBe("3V 1E 0D · 4 partidos · −5 juegos");
      expect(standingRecordLine({ ...standing, matches: 1 }, 1529.6)).toBe("3V 1E 0D · 1 partido · −5 juegos · Nivel Elo 1530");
    });
  });

  describe("season picker copy", () => {
    it("names the selected season and its status for screen readers", () => {
      expect(seasonPickerLabel({ year: 2026, quarter: 4, status: "active" })).toBe(
        "Temporada T4 2026, En curso. Cambiar temporada",
      );
    });

    it("heads the table as provisional while closing and final once snapshotted", () => {
      expect(standingsHeading("active", false)).toBe("Clasificación de la temporada");
      expect(standingsHeading("closing", false)).toBe("Podio provisional y clasificación");
      expect(standingsHeading("closed", true)).toBe("Clasificación final");
      expect(standingsHeading("closed", false)).toBe("Clasificación de la temporada");
    });
  });
});

describe("season-recap", () => {
  const names: Record<string, string> = { a: "Ana", b: "Luis", c: "Marta", d: "Pablo" };
  const nameOf = (id: string) => names[id] ?? "Jugador eliminado";

  const standing = (playerId: string, rank: number, points: number, matches = 8) => ({
    playerId, rank, points, matches, wins: 0, draws: 0, losses: 0, gamesFor: 0, gamesAgainst: 0, gameDifference: 0,
  }) as SeasonStanding;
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
      expect(notes.podiumNotes).toEqual([write(notes.retroactiveNote)]);
      expect(notes.correctedNotes.size).toBe(0);
    });
  });
});

describe("wrapped", () => {
  it("has a catalog message for every slide title, edition and hours label", () => {
    const sets = Array.from({ length: 10 }, (_, d) => {
      const date = new Date(Date.UTC(2026, 2, 1 + d, 18)).toISOString();
      return { id: `w${d}`, groupId: "g", date, createdAt: date, team1: ["a", "b"], team2: ["c", "d"], sets: [{ team1Score: 6, team2Score: 2 }] };
    });
    const input = {
      year: 2026,
      timeZone: "Europe/Madrid",
      matches: sets,
      events: [],
      votes: [],
      ratingEvents: [],
      players: ["a", "b", "c", "d"].map((id) => ({ id, name: id })),
    };
    for (const now of [new Date("2026-06-01T00:00:00Z"), new Date("2027-01-02T00:00:00Z")]) {
      // `write` throws on a key the catalog doesn't have.
      vitestExpect(() => write(wrapped.computeGroupWrapped({ ...input, now }))).not.toThrow();
      vitestExpect(() => write(wrapped.computePlayerWrapped({ ...input, now, playerId: "a" }))).not.toThrow();
    }
  });
});
