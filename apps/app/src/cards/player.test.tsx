import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { GroupElo } from "@padelaso/domain/elo";
import type { SeasonStanding } from "@padelaso/domain/seasons";
import type { Match, MatchEvent, MatchEventType } from "@padelaso/domain/types";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { playerCardImage, type PlayerCardData } from "./player";
import { cardLayout } from "./theme";

const group = { name: "Los del jueves", emoji: "🎾" };
const ana = { id: "ana", name: "Ana", emoji: "🦊" };
const DAY = 86_400_000;

const match = (id: string, daysAgo: number, team1: string[], team2: string[], won: boolean): Match => ({
  id,
  groupId: "g",
  date: new Date(Date.now() - daysAgo * DAY).toISOString(),
  createdAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
  team1,
  team2,
  sets: [won ? { team1Score: 6, team2Score: 3 } : { team1Score: 2, team2Score: 6 }],
});

let sequence = 0;
const events = (matchId: string, playerId: string, types: MatchEventType[]): MatchEvent[] =>
  types.map((type) => ({ id: `e${++sequence}`, matchId, playerId, type, createdAt: "2026-12-01T00:00:00Z" }) as MatchEvent);

// A recent win and an old loss: the 30-day card shows only the win.
const MATCHES = [
  match("recent", 5, ["ana", "luis"], ["marta", "nuria"], true),
  match("old", 200, ["ana", "marta"], ["luis", "nuria"], false),
];
const EVENTS = [
  ...events("recent", "ana", ["vibora", "vibora", "bola_fuera"]),
  // «Showman»: a battle cry and an epic fall in the same match.
  ...events("old", "ana", ["grito_guerra", "caida_epica"]),
];

const ELO: GroupElo = {
  groupId: "g",
  ratings: [{ playerId: "ana", rating: 1565.4, matches: 4, provisional: true, lastMatchId: "recent" }],
  events: [],
};

const standing = (rank: number, points: number) => ({ playerId: "ana", rank, points }) as SeasonStanding;

async function card(data: Partial<PlayerCardData>, locale: Locale = "es") {
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  const element = playerCardImage(
    { group, layout: cardLayout("story"), t, write },
    { player: ana, matches: MATCHES, events: EVENTS, range: "all", elo: null, season: null, ...data },
  );
  return renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

describe("player card image", () => {
  it("shows the cromo's numbers for the chosen period", async () => {
    const all = await card({});
    expect(all).toContain("Todo el historial");
    expect(all).toContain("2 Partidos 1 Victorias 50% % de victorias");
    expect(all).toContain("🎯 2 Aciertos 🫠 2 Fallos ✨ 1 Espectáculo");
    expect(all).toContain("Víbora letal ×2");
    expect(all).toContain("Logros 🗣️ Showman");

    const lastMonth = await card({ range: "30d" });
    expect(lastMonth).toContain("Últimos 30 días");
    expect(lastMonth).toContain("1 Partidos 1 Victorias 100% % de victorias");
    expect(lastMonth).toContain("🎯 2 Aciertos 🫠 1 Fallos ✨ 0 Espectáculo");
    expect(lastMonth).not.toContain("Showman");
  });

  it("shows a neutral Sello and no achievements for a player without events", async () => {
    const text = await card({ events: [] });
    expect(text).toContain("Sello por estrenar");
    expect(text).not.toContain("Logros");
  });

  it("shows the Nivel Elo, and a season place only on the podium", async () => {
    const podium = await card({ elo: ELO, season: [standing(2, 12)] });
    expect(podium).toContain("Nivel Elo 1565 Nivel en calibración · 4/10");
    expect(podium).toContain("Esta temporada 🥈 2.º · 12 pts");

    // A low place isn't shown: only the points.
    const fourth = await card({ season: [standing(4, 7)] });
    expect(fourth).toContain("Esta temporada 7 pts");
    expect(fourth).not.toContain("4.º");
  });

  it("writes in the reader's language", async () => {
    const english = await card({ events: [] }, "en");
    expect(english).toContain("All time");
    expect(english).toContain("2 Matches 1 Wins 50% Win rate");
    expect(english).toContain("Signature move to come");
  });
});
