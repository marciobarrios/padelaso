import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { CardFormat } from "@padelaso/data/cards";
import type { MatchEvent, MatchVote } from "@padelaso/domain/types";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { MatchCardView, type MatchCardData } from "./match";
import { cardLayout } from "./theme";

const group = { id: "g", name: "Los del jueves", emoji: "🎾" };

const players = [
  { id: "ana", name: "Ana", emoji: "🦅" },
  { id: "bea", name: "Bea", emoji: "🐍" },
  { id: "carla", name: "Carla", emoji: "🧱" },
  // "dani" was deleted: the match keeps the id, the group has no player.
];

const rating = (playerId: string, team: 1 | 2, change: number, provisional = false) => ({
  playerId,
  team,
  result: team === 1 ? ("win" as const) : ("loss" as const),
  points: team === 1 ? 3 : 1,
  before: 1500,
  after: 1500 + change,
  change,
  provisional,
});

const event = (playerId: string, type: MatchEvent["type"], minute: number): MatchEvent => ({
  id: `${playerId}-${type}-${minute}`,
  matchId: "m",
  playerId,
  type,
  createdAt: `2026-12-09T19:${String(minute).padStart(2, "0")}:00Z`,
});

const mvpVote = (voter: string, votedFor: string): MatchVote => ({
  id: voter,
  matchId: "m",
  voterPlayerId: voter,
  votedForPlayerId: votedFor,
  voteType: "mvp",
  createdAt: "2026-12-09T20:00:00Z",
});

const played: MatchCardData = {
  match: {
    id: "m",
    groupId: "g",
    date: "2026-12-09T19:00:00Z",
    createdAt: "2026-12-09T19:00:00Z",
    courtNumber: 4,
    team1: ["ana", "bea"],
    team2: ["carla", "dani"],
    sets: [
      { team1Score: 6, team2Score: 4 },
      { team1Score: 7, team2Score: 5 },
    ],
    finishedAt: "2026-12-09T20:30:00Z",
  },
  events: [event("bea", "vibora", 1), event("bea", "vibora", 2), event("carla", "cinta", 3), event("dani", "ace", 4), event("ana", "doble_falta", 5)],
  votes: [mvpVote("ana", "bea"), mvpVote("carla", "bea"), mvpVote("dani", "ana")],
  players,
  rating: {
    changes: [rating("ana", 1, 12, true), rating("bea", 1, 9), rating("carla", 2, -8), rating("dani", 2, -9)],
    teams: [],
    anyProvisional: true,
  },
  seasonsEnabled: true,
  rivalry: null,
};

async function draw(data: MatchCardData, locale: Locale, format: CardFormat = "square"): Promise<string> {
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  const element = MatchCardView({ data, context: { group, layout: cardLayout(format), locale, t, write } }) as ReactElement;
  return renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

describe("match card", () => {
  it("shows the result, pairs, highlights, MVP, season points and Elo as the match detail does, in the reader's language", async () => {
    const spanish = await draw(played, "es");
    expect(spanish).toContain("miércoles, 9 de diciembre · Pista 4");
    expect(spanish).toContain("🏆 Ana y Bea 🏆 MVP · Bea");
    // Bea has 2 of 3 MVP votes; Ana calibrates; Dani was deleted.
    expect(spanish).toContain("Bea +3 puntos");
    expect(spanish).toContain("Ana +3 puntos · Nivel en calibración");
    expect(spanish).toContain("[Jugador eliminado] +1 punto ↓ −9");
    // Showtime first, then hits by count; the miss doesn't fit in three. A deleted player's event shows no name.
    expect(spanish).toMatch(/Bendita red · Carla .*Víbora letal · Bea ×2 .*🎯 Ace Padelaso/);
    expect(spanish).not.toContain("Doble falta");

    const english = await draw(played, "en");
    expect(english).toContain("Wednesday, December 9 · Court 4");
    expect(english).toContain("🏆 Ana and Bea");
    expect(english).toContain("🏆 MVP · Bea");
    expect(english).toContain("Bea +3 points");
  });

  it("tells the match's story in 9:16 in place of the lines it covers, only when it fits", async () => {
    const story = await draw(played, "es", "story");
    expect(story).toContain("Carla: Bendita red. La pifia la firmó Ana: Doble falta. Los votos no mienten: MVP para Bea (2 de 3).");
    expect(story).not.toContain("🏆 MVP");
    expect(story).not.toContain("×2");
    expect(await draw(played, "en", "story")).toContain("The blooper goes to Ana: Double fault.");
    expect(await draw(played, "es")).not.toContain("Los votos no mienten");

    const long = players.map((player) => ({ ...player, name: player.name.repeat(12) }));
    expect(await draw({ ...played, players: long }, "es", "story")).toContain("🏆 MVP");
    // Only the result to tell: the score already says it.
    expect(await draw({ ...played, events: [], votes: [] }, "es", "story")).not.toContain("no cedieron");
  });

  it("names each combo pulled off in the match and who did it, in the rivalry line's place", async () => {
    // Ana's three double faults make both Faltón (two) and Triple Castigo (three).
    const revenge = { playerId: "ana", code: "revenge" as const, rivalId: "carla", matches: 4, wins: 1, losses: 3 };
    const events = [...played.events, event("ana", "doble_falta", 6), event("ana", "doble_falta", 7)];
    const combos = await draw({ ...played, events, rivalry: revenge }, "es");
    expect(combos).toContain("Combos: 🚫 Faltón (Ana) · 🛑 Triple Castigo (Ana)");
    // Both lines don't fit: the score card would be cut.
    expect(combos).not.toContain("Venganza");
    expect(await draw(played, "es")).not.toContain("Combos");
  });

  it("tells the rivalry moment about both players, never as «you»: the image is for the group chat", async () => {
    const revenge = { playerId: "ana", code: "revenge" as const, rivalId: "carla", matches: 4, wins: 1, losses: 3 };
    expect(await draw({ ...played, rivalry: revenge }, "es", "square")).toContain("🔥 ¡Venganza! Ana por fin le gana a Carla, su bestia negra");
  });

  it("leaves out what wasn't recorded: highlights, votes, season points when seasons are off, Elo when unrated", async () => {
    const quiet: MatchCardData = {
      ...played,
      match: { ...played.match, courtNumber: null, sets: [{ team1Score: 6, team2Score: 6 }] },
      events: [],
      votes: [mvpVote("ana", "bea"), mvpVote("carla", "bea")],
      seasonsEnabled: false,
    };
    const text = await draw(quiet, "es", "square");
    expect(text).toContain("miércoles, 9 de diciembre Ana · Bea Carla · 👤");
    expect(text).toContain("🤝 Empate");
    expect(text).not.toMatch(/MVP|puntos|Pista|·.*×/);

    const unrated = await draw({ ...quiet, rating: null }, "es", "square");
    expect(unrated).not.toMatch(/[↑↓=] [+−0]/);
  });
});
