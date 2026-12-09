import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { CardFormat } from "@padelaso/data/cards";
import type { SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import { standingsTable } from "@padelaso/domain/seasons";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { SeasonRecapCard, type SeasonRecapData } from "./season-recap";
import { cardLayout } from "./theme";

const group = { id: "g", name: "Los del jueves", emoji: "🎾" };

const season: GroupSeason = {
  id: "s",
  year: 2026,
  quarter: 3,
  startsOn: "2026-07-01",
  endsOn: "2026-09-30",
  timezone: "Europe/Madrid",
  startsAt: "2026-06-30T22:00:00.000Z",
  endsAt: "2026-09-30T22:00:00.000Z",
  closesAt: "2026-10-07T22:00:00.000Z",
  ruleVersion: 1,
  status: "closed",
  backfilledAt: null,
  closedAt: "2026-10-07T22:00:00.000Z",
  correctedAt: "2026-10-12T10:00:00.000Z",
};

const tally = (playerId: string, points: number, matches: number) => ({
  playerId, matches, wins: 0, draws: 0, losses: 0, points, gamesFor: 0, gamesAgainst: 0,
});

// Ana and Luis share first place; Marta is third but below the podium minimum,
// so the place is vacant; «gone» is a deleted player.
const standings = standingsTable("2026-Q3", [
  { rank: 1, tally: tally("ana", 20, 10) },
  { rank: 1, tally: tally("luis", 20, 10) },
  { rank: 3, tally: tally("marta", 18, 4) },
  { rank: 4, tally: tally("gone", 9, 8) },
]);

const award = (a: Omit<StoredSeasonAward, "grantedAt" | "weekStart">) =>
  ({ weekStart: null, grantedAt: "2026-10-07T22:00:00.000Z", ...a }) as StoredSeasonAward;

const snapshot = (version: number, takenAt: string, awards: StoredSeasonAward[]): SeasonSnapshot => ({
  season: "2026-Q3",
  version,
  kind: version === 1 ? "closure" : "correction",
  correctionId: version === 1 ? null : "c",
  ruleVersion: 1,
  takenAt,
  standings,
  champions: [],
  podium: [],
  awards,
});

// A correction made Luis co-champion: the card shows the latest version and says so.
const versions = [
  snapshot(1, "2026-10-07T22:00:00.000Z", [
    award({ award: "champion", playerId: "ana", evidence: { rank: 1, points: 20, matches: 10 } }),
    award({ award: "podium", playerId: "ana", evidence: { rank: 1, points: 20, matches: 10 } }),
  ]),
  snapshot(2, "2026-10-12T10:00:00.000Z", [
    award({ award: "champion", playerId: "ana", evidence: { rank: 1, points: 20, matches: 10 } }),
    award({ award: "champion", playerId: "luis", evidence: { rank: 1, points: 20, matches: 10 } }),
    award({ award: "podium", playerId: "ana", evidence: { rank: 1, points: 20, matches: 10 } }),
    award({ award: "podium", playerId: "luis", evidence: { rank: 1, points: 20, matches: 10 } }),
    award({ award: "on_fire", playerId: "gone", evidence: { streak: 5, fromMatchId: "m1", toMatchId: "m5" } }),
    award({
      award: "dream_team",
      playerId: "ana",
      evidence: { partners: [{ partnerId: "luis", matches: 6, wins: 5, draws: 0, losses: 1, gameDifference: 20 }] },
    }),
    award({
      award: "dream_team",
      playerId: "luis",
      evidence: { partners: [{ partnerId: "ana", matches: 6, wins: 5, draws: 0, losses: 1, gameDifference: 20 }] },
    }),
  ]),
];

const data: SeasonRecapData = {
  season,
  versions,
  names: new Map([["ana", "Ana"], ["luis", "Luis"], ["marta", "Marta"]]),
  matches: 14,
  topMoment: { type: "vibora", count: 9 },
};

async function card(format: CardFormat, locale: Locale) {
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  const element = <SeasonRecapCard context={{ group, layout: cardLayout(format), locale, t, write }} data={data} />;
  return renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

// The PNG itself (size, the endpoint's 401/404) goes through the shared route, tested in the base.
describe("season recap card", () => {
  it("shows the finalized recap as the season tab does: co-champions, vacant places and trophies, corrections", async () => {
    const story = await card("story", "es");
    expect(story).toContain("T3 2026 · 14 partidos · 4 jugadores");
    expect(story).toContain("Campeones (empate): Ana y Luis");
    expect(story).toContain("Desierto");
    expect(story).toContain("Pareja de oro · Corregido el 12 de octubre Ana y Luis · 5 victorias en 6 partidos juntos");
    expect(story).toContain("[Jugador eliminado] · 5 victorias seguidas");
    expect(story).toContain("Desierto: nadie llegó a 15 partidos");
    // The season's correction and the podium's are the same day: said once in the footnote; then beside each trophy it changed, as on screen.
    expect(story.match(/Corregido el 12 de octubre/g)).toHaveLength(3);
    expect(story).toContain("Víbora letal ×9");

    const english = await card("story", "en");
    expect(english).toContain("Champions (tied): Ana and Luis");
    expect(english).toContain("Corrected on October 12");
  });

  it("keeps the square card to the trophies someone won, and the link preview to the podium", async () => {
    const square = await card("square", "es");
    expect(square).toContain("Campeones (empate): Ana y Luis");
    expect(square).toContain("Pareja de oro");
    expect(square).not.toContain("nadie llegó a 15 partidos");
    expect(square).not.toContain("Víbora");

    const og = await card("og", "es");
    expect(og).toContain("Campeones (empate): Ana y Luis");
    expect(og).not.toContain("Pareja de oro");
  });
});
