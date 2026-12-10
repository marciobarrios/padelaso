import { describe, expect, it } from "vitest";
import { parseShareLanding, shareLandingPath, shareLinkPath, WRAPPED_LANDING_PATH, type ShareTarget } from "../src/share-links";
import { parseSeasonParam, seasonSharePath } from "../src/season-recap";

const group = "12345678-1234-4234-8234-123456789abc";
const id = "abcdef12-1234-4234-8234-123456789abc";

// The links people get with a shared card: installed apps (App Links,
// Universal Links) and the web landing both read them back.
describe("share links", () => {
  it.each<[ShareTarget, string]>([
    [{ kind: "match", groupId: group, matchId: id }, `/compartido/partido?grupo=${group}&partido=${id}`],
    [{ kind: "player", groupId: group, playerId: id }, `/compartido/jugador?grupo=${group}&jugador=${id}`],
    [{ kind: "season", groupId: group, season: "2026-Q3" }, seasonSharePath(group, "2026-Q3")],
    [{ kind: "wrapped", groupId: group, year: 2026 }, `/wrapped/compartido?grupo=${group}&anio=2026`],
  ])("%o is shared as %s and its landing reads it back", (target, link) => {
    expect(shareLinkPath(target)).toBe(link);
    const landing = new URL(shareLandingPath(target), "https://app.padelaso.com");
    const segment = landing.pathname === WRAPPED_LANDING_PATH ? "wrapped" : landing.pathname.split("/")[2]!;
    expect(parseShareLanding(segment, landing.searchParams)).toEqual(target);
  });

  it("reads seasons as season-recap does", () => {
    for (const season of ["2026-Q1", "2026-Q4", "2026-Q5", "26-Q1", "2026-q1"])
      expect(parseShareLanding("temporada", new URLSearchParams({ grupo: group, temporada: season }))?.kind === "season")
        .toBe(parseSeasonParam(season) !== null);
  });
});
