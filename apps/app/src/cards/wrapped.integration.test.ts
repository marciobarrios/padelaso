import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FORMATS, cardImagePath, type CardFormat } from "@padelaso/data/cards";
import { integrationFixtures, must, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { wrappedGroupCard, wrappedPlayerCard } from "./wrapped";

const ORIGIN = "https://padelaso.test";
const { admin, createUser, createGroup, cleanup } = integrationFixtures("wrapped-card");
const playerRoute = cardRoute(wrappedPlayerCard);
const groupRoute = cardRoute(wrappedGroupCard);
const YEAR = String(new Date().getUTCFullYear());

let member: TestUser;
let outsider: TestUser;
let groupId: string;
let playerId: string;

const get = (route: typeof playerRoute, card: string, user: TestUser, format: CardFormat, params: Record<string, string>) =>
  route(new Request(`${ORIGIN}${cardImagePath({ card, groupId, format, params: { year: YEAR, ...params } })}`, {
    headers: { authorization: `Bearer ${user.jwt}` },
  }));

describe("wrapped card images", () => {
  beforeAll(async () => {
    member = await createUser("member");
    outsider = await createUser("outsider");
    groupId = await createGroup("Wrapped", member.id);
    await createGroup("Otro grupo", outsider.id);
    const players: string[] = [];
    for (const name of ["Ana", "Luis", "Marta", "Nuria"]) {
      players.push((must(await admin.from("players").insert({ group_id: groupId, name, emoji: "🦊", created_by: member.id }).select("id").single()) as { id: string }).id);
    }
    playerId = players[0];
    // Ten sets this year, enough for the player's and the group's Wrapped.
    must(await admin.from("matches").insert(
      Array.from({ length: 10 }, (_, i) => ({
        group_id: groupId, created_by: member.id, team1: players.slice(0, 2), team2: players.slice(2),
        date: new Date(Date.UTC(Number(YEAR), 0, 1 + i, 18)).toISOString(),
        sets: [{ team1Score: 6, team2Score: i % 3 === 0 ? 7 : 3 }],
      })),
    ).select("id"));
  });
  afterAll(cleanup);

  beforeEach(() => {
    // Twemoji stays offline: a flat emoji-sized SVG stands in.
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url instanceof Request ? url.url : url);
      if (target.includes("twemoji")) {
        return Promise.resolve(new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="18" fill="#fc0"/></svg>'));
      }
      return /jsdelivr|googleapis/.test(target) ? Promise.resolve(new Response(null, { status: 404 })) : realFetch(url, init);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["story", "wrapped-player", { player: "", slide: "summary" }],
    ["square", "wrapped-player", { player: "", slide: "sets" }],
    ["story", "wrapped-group", { slide: "totals" }],
    ["square", "wrapped-group", { slide: "summary" }],
  ] as const)("draws a member's %s %s image from the group's data, under 300 KB", async (format, card, params) => {
    const route = card === "wrapped-player" ? playerRoute : groupRoute;
    const response = await get(route, card, member, format, "player" in params ? { ...params, player: playerId } : params);
    expect(response.status).toBe(200);
    const png = new Uint8Array(await response.arrayBuffer());
    const header = new DataView(png.buffer);
    expect({ width: header.getUint32(16), height: header.getUint32(20) }).toEqual(CARD_FORMATS[format]);
    expect(png.byteLength).toBeLessThan(300 * 1024);
  });

  it("gives someone outside the group nothing, as if the group didn't exist", async () => {
    expect((await get(playerRoute, "wrapped-player", outsider, "story", { player: playerId, slide: "summary" })).status).toBe(404);
    expect((await get(groupRoute, "wrapped-group", outsider, "story", { slide: "summary" })).status).toBe(404);
  });

  it("has no image for a slide without data", async () => {
    // Nobody recorded a moment: no signature move.
    expect((await get(playerRoute, "wrapped-player", member, "story", { player: playerId, slide: "signature" })).status).toBe(404);
  });
});
