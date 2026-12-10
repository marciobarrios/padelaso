import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { CardFormat } from "@padelaso/data/cards";
import type { Match, MatchEvent, MatchEventType } from "@padelaso/domain/types";
import { computeGroupWrapped, computePlayerWrapped, type WrappedInput } from "@padelaso/domain/wrapped";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { cardLayout } from "./theme";
import { GROUP_WRAPPED_SLIDES, groupWrappedImage, PLAYER_WRAPPED_SLIDES, playerWrappedImage } from "./wrapped";

const group = { id: "g", name: "Los del jueves", emoji: "🎾" };
const LONG = "Bea de los Santos Inocentes y Martínez-Villanueva";

// «gone» is a deleted player (not in the list); Eva opted out of the group slides.
const players = [
  { id: "ana", name: "Ana" },
  { id: "bea", name: LONG },
  { id: "carla", name: "Carla" },
  { id: "dani", name: "Dani" },
  { id: "eva", name: "Eva" },
];

let seq = 0;
function set(day: number, team1: string, team2: string, score: [number, number]): Match {
  const date = new Date(Date.UTC(2026, 2, 1 + day, 18)).toISOString();
  return { id: `m${++seq}`, groupId: "g", date, createdAt: date, finishedAt: date, team1: team1.split(","), team2: team2.split(","), sets: [{ team1Score: score[0], team2Score: score[1] }] };
}

const matches = [
  ...[0, 1, 2].map((d) => set(d, "ana,bea", "carla,dani", [6, 2])),
  ...[3, 4, 5, 6].map((d) => set(d, "ana,carla", "dani,eva", [2, 6])),
  ...[7, 8, 9, 10, 11].map((d) => set(d, "ana,bea", "dani,gone", [6, 3])),
  ...[12, 13].map((d) => set(d, "carla,dani", "bea,gone", [6, 4])),
];

const event = (match: Match, playerId: string, type: MatchEventType): MatchEvent => ({ id: `e${++seq}`, matchId: match.id, playerId, type, createdAt: match.createdAt });
const events = [
  event(matches[0], "ana", "ace"),
  event(matches[0], "ana", "ace"),
  event(matches[0], "ana", "magic"),
  event(matches[1], "ana", "bajada_muro"),
  event(matches[3], "eva", "grito_guerra"),
  event(matches[12], "gone", "magic"),
];

const input: WrappedInput = {
  year: 2026,
  timeZone: "Europe/Madrid",
  matches,
  events,
  votes: [{ matchId: matches[0].id, voteType: "mvp", votedForPlayerId: "ana" }],
  players,
  excludedPlayers: new Set(["eva"]),
  now: new Date("2026-12-10T12:00:00Z"),
};
const names = new Map(players.map((p) => [p.id, p.name]));

async function context(format: CardFormat, locale: Locale) {
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  return { group, layout: cardLayout(format), locale, t, write };
}

const text = (element: ReactElement | null) =>
  element ? renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim() : null;

async function playerCard(slide: (typeof PLAYER_WRAPPED_SLIDES)[number], locale: Locale = "es", format: CardFormat = "story", playerId = "ana") {
  const wrapped = computePlayerWrapped({ ...input, playerId });
  return text(playerWrappedImage({ context: await context(format, locale), wrapped, names, slide }));
}

async function groupCard(slide: (typeof GROUP_WRAPPED_SLIDES)[number], locale: Locale = "es", format: CardFormat = "story") {
  return text(groupWrappedImage({ context: await context(format, locale), wrapped: computeGroupWrapped(input), names, slide, timeZone: "Europe/Madrid" }));
}

// The PNG itself (size, the endpoint's 401/404) goes through the shared route: wrapped.integration.test.ts.
describe("wrapped cards", () => {
  it.each(["es", "en", "ca"] as const)("draw every slide the Wrapped shows, and only those, in %s, saying sets and never matches", async (locale) => {
    const player = computePlayerWrapped({ ...input, playerId: "ana" });
    const group = computeGroupWrapped(input);
    for (const format of ["story", "square"] as const) {
      for (const slide of PLAYER_WRAPPED_SLIDES) {
        const shown = slide === "summary" || player.slides.find((s) => s.id === slide)!.shown;
        const card = await playerCard(slide, locale, format);
        expect(card !== null, `player ${slide}`).toBe(shown);
        expect(card ?? "").not.toMatch(/partid|match|partit/i);
      }
      for (const slide of GROUP_WRAPPED_SLIDES) {
        const shown = slide === "summary" || group.slides.find((s) => s.id === slide)!.shown;
        const card = await groupCard(slide, locale, format);
        expect(card !== null, `group ${slide}`).toBe(shown);
        expect(card ?? "").not.toMatch(/partid|match|partit/i);
      }
    }
  });

  it("shows the Wrapped's own numbers: sets, record, rivals and the year's moments", async () => {
    expect(await playerCard("sets")).toContain("12 sets jugados 8 ganados · 4 perdidos 67 % de victorias");
    expect(await playerCard("sets", "en")).toContain("12 sets played 8 won · 4 lost 67% won");
    expect(await playerCard("sets", "ca")).toContain("12 sets jugats 8 guanyats · 4 perduts");
    const rivals = await playerCard("rivals");
    expect(rivals).toContain("A quién dominas Carla 3-0 en 3 sets");
    expect(rivals).toContain("Tu bestia negra Eva 0-4 en 4 sets");
    expect(await groupCard("totals")).toContain("14 sets jugados");
    expect(await playerCard("summary")).toContain("Mi Wrapped 2026, de momento");
    expect(await groupCard("summary", "en")).toContain("The group's 2026 Wrapped, so far");
  });

  it("never names a deleted or opted-out player on the group's images", async () => {
    for (const slide of GROUP_WRAPPED_SLIDES) {
      const card = (await groupCard(slide)) ?? "";
      expect(card).not.toContain("Eva");
      expect(card).not.toContain("gone");
    }
    // Long names stay whole in the text; the line cuts them with «…» when drawn.
    expect(await groupCard("epicSet")).toMatch(/Ana y Bea de los Santos Inocentes y Martínez-Villanueva vs Carla y Dani/);
  });

  it("has no image for a player below the minimum sets", async () => {
    expect(await playerCard("summary", "es", "story", "eva")).toBeNull();
    expect(await playerCard("sets", "es", "story", "eva")).toBeNull();
  });
});
