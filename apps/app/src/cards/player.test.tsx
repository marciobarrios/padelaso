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
const match = (id: string, date: string, team1: string[], team2: string[], won: boolean): Match => ({
  id,
  groupId: "g",
  date,
  createdAt: date,
  team1,
  team2,
  sets: [won ? { team1Score: 6, team2Score: 3 } : { team1Score: 2, team2Score: 6 }],
});

let sequence = 0;
const events = (matchId: string, playerId: string, types: MatchEventType[]): MatchEvent[] =>
  types.map((type) => ({ id: `e${++sequence}`, matchId, playerId, type, createdAt: "2026-12-01T00:00:00Z" }) as MatchEvent);

// A Q4 win and a Q1 loss: a 2026-Q4 card shows only the win; 2026 keeps both.
const MATCHES = [
  match("recent", "2026-11-15T18:00:00Z", ["ana", "luis"], ["marta", "nuria"], true),
  match("old", "2026-02-01T18:00:00Z", ["ana", "marta"], ["luis", "nuria"], false),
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
    { player: ana, matches: MATCHES, events: EVENTS, period: "all", timeZone: "Europe/Madrid", elo: null, season: null, ...data },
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

    const season = await card({ period: "2026-Q4" });
    expect(season).toContain("Temporada T4 2026");
    expect(season).toContain("1 Partidos 1 Victorias 100% % de victorias");
    expect(season).toContain("🎯 2 Aciertos 🫠 1 Fallos ✨ 0 Espectáculo");
    expect(season).not.toContain("Showman");

    const year = await card({ period: "2026" });
    expect(year).toContain("2026");
    expect(year).toContain("2 Partidos 1 Victorias 50% % de victorias");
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
});
