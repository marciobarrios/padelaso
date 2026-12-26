// The match story only says what was recorded of the match (MAR-557).

import { describe, expect, it } from "vitest";

import { computeGroupElo, type EloMatch } from "@padelaso/domain/elo";
import { getMatchRatingSummary } from "@padelaso/domain/elo-display";
import { matchStory, type MatchStoryInput } from "@padelaso/domain/match-story";
import type { MatchEventType } from "@padelaso/domain/types";
import { write } from "./spanish";

const players = new Map(
  [["a", "Ana"], ["b", "Bea"], ["c", "Carlos"], ["d", "Dani"], ["e", "Eva"]].map(([id, name]) => [id, { id, name, emoji: "🎾" }]),
);
const sets = (score: string) =>
  score.split(" ").filter(Boolean).map((set) => {
    const [team1Score, team2Score] = set.split("-").map(Number);
    return { team1Score, team2Score };
  });
/** «b:ace c:remate_red», in the order they happened. */
const events = (list: string) =>
  list.split(" ").filter(Boolean).map((event, i) => {
    const [playerId, type] = event.split(":");
    return { playerId, type: type as MatchEventType, createdAt: new Date(i) };
  });
const votes = (list: string) => [...list].map((votedForPlayerId) => ({ voteType: "mvp", votedForPlayerId }));

/** Ana and Bea against Carlos and Dani. */
const story = (score: string, input: Partial<MatchStoryInput> = {}) =>
  write(
    matchStory({
      match: { team1: ["a", "b"], team2: ["c", "d"], sets: sets(score), finishedAt: "2026-12-01T20:00:00Z" },
      events: [],
      votes: [],
      rating: null,
      players,
      deletedLabel: "[Jugador eliminado]",
      ...input,
    }),
  );

const day = (n: number) => new Date(Date.UTC(2026, 6, n, 18)).toISOString();
const played = (id: string, n: number, score: string): EloMatch => ({
  id, groupId: "g", date: day(n), createdAt: day(n), team1: ["a", "b"], team2: ["c", "d"], sets: sets(score),
});
const ratingOf = (history: string, score: string) =>
  getMatchRatingSummary(
    computeGroupElo("g", [...Array.from({ length: 12 }, (_, i) => played(`m${i + 10}`, i + 1, history)), played("last", 20, score)]).events,
    "last",
  );

describe("matchStory", () => {
  it.each([
    ["6-4", "Ana y Bea ganaron a Carlos y Dani: 6-4."],
    ["4-6 2-6", "Carlos y Dani no cedieron ni un set ante Ana y Bea: 6-4, 6-2."],
    ["4-6 6-3 10-7", "¡Remontada! Ana y Bea perdieron el primer set y acabaron ganando a Carlos y Dani: 4-6, 6-3, 10-7."],
    ["6-4 3-6 10-7", "Hubo que ir al último set, y Ana y Bea ganaron a Carlos y Dani: 6-4, 3-6, 10-7."],
    // The last set was played with the match already won.
    ["6-4 6-3 2-6", "Ana y Bea ganaron a Carlos y Dani: 6-4, 6-3, 2-6."],
    ["6-4 4-6", "Ana y Bea contra Carlos y Dani acabó en empate: 6-4, 4-6."],
  ])("tells only the result of %s when nothing else was recorded, even if rated", (score, line) => {
    expect(story(score, { rating: ratingOf("6-1", "6-4") })).toEqual([line]);
  });

  it("tells the moments, the combo, the MVP and the Elo in at most five sentences", () => {
    expect(
      story("4-6 6-3 7-5", {
        events: events("d:remate_red a:ace b:grito_guerra b:grito_guerra"),
        votes: votes("bbd"),
        rating: ratingOf("1-6", "6-4"),
      }),
    ).toEqual([
      expect.stringContaining("¡Remontada!"),
      "El espectáculo lo puso Bea: Grito de guerra ×2.",
      "Bea desbloqueó un logro: Gritón.",
      "Los votos no mienten: MVP para Bea (2 de 3).",
      expect.stringMatching(/^Y contra pronóstico: el Elo daba a Ana y Bea un \d\d % de opciones\.$/),
    ]);
  });

  it("tells a miss, a losing or shared MVP, and the biggest rise when the result was no surprise", () => {
    expect(story("6-4", { events: events("a:ace c:doble_falta"), votes: votes("ccc"), rating: ratingOf("6-1", "6-4") })).toEqual([
      "Ana y Bea ganaron a Carlos y Dani: 6-4.",
      "Ana se lució: Ace.",
      "La pifia la firmó Carlos: Doble falta.",
      "Perder no le quitó el MVP a Carlos: 3 de 3 votos.",
      expect.stringMatching(/^El mayor premio en Elo: \+\d+ para Ana y Bea\.$/),
    ]);
    expect(story("6-4", { votes: votes("abab") })).toContain("El MVP se reparte entre Ana y Bea.");
  });

  it("leaves out an undecided vote, and anyone not in the match or deleted", () => {
    const result = "Ana y Bea ganaron a Carlos y Dani: 6-4.";
    expect(story("6-4", { votes: votes("aa") })).toEqual([result]);
    expect(story("6-4", { events: events("e:ace"), votes: votes("eee") })).toEqual([result]);
    const withoutDani = new Map([...players].filter(([id]) => id !== "d"));
    expect(story("6-4", { events: events("d:ace"), players: withoutDani })).toEqual([
      "Ana y Bea ganaron a Carlos y [Jugador eliminado]: 6-4.",
    ]);
  });

  it("leaves out the Elo while the ratings are still from before the match was corrected", () => {
    expect(story("4-6", { events: events("a:ace"), rating: ratingOf("6-1", "6-4") })).toEqual([
      "Carlos y Dani ganaron a Ana y Bea: 6-4.",
      "Ana se lució: Ace.",
    ]);
    const swapped = { team1: ["a", "c"], team2: ["b", "d"], sets: sets("6-4") };
    expect(story("", { match: swapped, events: events("a:ace"), rating: ratingOf("6-1", "6-4") })).toEqual([
      "Ana y Carlos ganaron a Bea y Dani: 6-4.",
      "Ana se lució: Ace.",
    ]);
  });

  it("has no story for a live match or one without a score", () => {
    expect(story("")).toEqual([]);
    expect(story("0-0", { events: events("a:ace") })).toEqual([]);
    const match = { team1: ["a", "b"], team2: ["c", "d"], sets: sets("6-4"), finishedAt: null };
    expect(story("", { match })).toEqual([]);
  });
});
