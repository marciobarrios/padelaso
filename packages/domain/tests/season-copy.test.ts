import { describe, expect, it } from "vitest";
import { correctedLabel, daysLeft, formatSigned, graceBanner, nextPositionText, timeZoneLabel } from "../src/season-copy";
import type { GroupSeason } from "../src/season-lifecycle";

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

  it("counts the calendar days left in the group's timezone, and none once the season ended", () => {
    const season = { endsOn: "2026-12-31", timezone: "Europe/Madrid" };
    // 00:30 on 31 December in Madrid: the last day.
    expect(daysLeft(season, new Date("2026-12-30T23:30:00Z"))).toBe(1);
    // Across the October clock change: 1 October to 31 December is 92 days.
    expect(daysLeft({ endsOn: "2026-12-31", timezone: "Europe/Madrid" }, new Date("2026-09-30T22:30:00Z"))).toBe(92);
    expect(daysLeft(season, new Date("2026-12-01T10:00:00Z"))).toBe(31);
    expect(daysLeft(season, new Date("2027-01-01T10:00:00Z"))).toBeNull();
  });

  it("labels a corrected season with the correction date in the group's timezone", () => {
    expect(correctedLabel({ correctedAt: "2027-02-02T23:30:00Z", timezone: "Europe/Madrid" })).toBe("Corregido el 3 de febrero");
    expect(correctedLabel({ correctedAt: null, timezone: "Europe/Madrid" })).toBeNull();
  });

  it("signs numbers with a real minus sign", () => {
    expect([formatSigned(12), formatSigned(-8), formatSigned(0)]).toEqual(["+12", "−8", "0"]);
  });

  it("names time zones in Spanish", () => {
    expect(timeZoneLabel("Europe/Madrid")).toBe("Europa/Madrid");
    expect(timeZoneLabel("America/Argentina/Buenos_Aires")).toBe("América/Argentina/Buenos Aires");
  });
});
