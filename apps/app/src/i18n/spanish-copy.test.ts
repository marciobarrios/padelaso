// The Spanish messages that replaced hand-built strings (MAR-322) must read
// exactly as the components wrote them before, singular and plural alike.

import { describe, expect, it } from "vitest";
import { getTranslator } from "./translator";

describe("Spanish plurals and selects", async () => {
  const t = await getTranslator("es");

  it.each([
    ["groups.memberCount", 1, "1 miembro"],
    ["groups.memberCount", 2, "2 miembros"],
    ["stats.general.votes", 0, "0 votos"],
    ["stats.general.votes", 1, "1 voto"],
    ["stats.general.times", 1, "1 vez"],
    ["stats.general.times", 3, "3 veces"],
    ["seasons.daysLeft", 1, "Quedan 1 día"],
    ["seasons.daysLeft", 12, "Quedan 12 días"],
    ["seasons.history.closedSeasons", 1, "Títulos y trofeos de 1 temporada cerrada."],
    ["seasons.history.closedSeasons", 2, "Títulos y trofeos de 2 temporadas cerradas."],
    ["seasons.history.titles", 1, "1 título"],
    ["seasons.history.trophies", 4, "4 trofeos"],
  ] as const)("%s with %i", (key, count, expected) => {
    expect(t(key, { count })).toBe(expected);
  });

  it("counts one match in a player's record as «partido»", () => {
    expect(t("stats.general.record", { wins: 1, losses: 0, matches: 1 })).toBe("1V 0D · 1 partido");
    expect(t("stats.general.record", { wins: 2, losses: 1, matches: 3 })).toBe("2V 1D · 3 partidos");
  });

  it("reads streaks and ties as before", () => {
    expect(t("stats.general.streak", { count: 3, result: "win" })).toBe("Racha de 3 victorias");
    expect(t("stats.general.streak", { count: 1, result: "loss" })).toBe("Racha de 1 derrotas");
    expect(t("seasons.rank", { rank: 2, tied: "true" })).toBe("Puesto 2, empatado");
    expect(t("seasons.rank", { rank: 2, tied: "false" })).toBe("Puesto 2");
  });
});
