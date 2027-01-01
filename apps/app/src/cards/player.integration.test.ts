import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FORMATS, cardImagePath, type CardFormat } from "@padelaso/data/cards";
import { integrationFixtures, must, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { playerCard } from "./player";

const ORIGIN = "https://padelaso.test";
const { admin, createUser, createGroup, cleanup } = integrationFixtures("player-card");
const GET = cardRoute(playerCard);

let member: TestUser;
let groupId: string;
let otherGroupId: string;
let playerId: string;
let otherPlayerId: string;

const request = (format: CardFormat, group: string, player: string, params: Record<string, string> = {}) =>
  GET(new Request(`${ORIGIN}${cardImagePath({ card: "player", groupId: group, format, params: { player, ...params } })}`, {
    headers: { authorization: `Bearer ${member.jwt}` },
  }));

async function addPlayer(group: string, name: string) {
  return (must(await admin.from("players").insert({ group_id: group, name, emoji: "🦊", created_by: member.id }).select("id").single()) as { id: string }).id;
}

describe("player card image", () => {
  beforeAll(async () => {
    member = await createUser("member");
    groupId = await createGroup("Cromos", member.id);
    otherGroupId = await createGroup("Otro grupo", member.id);
    const players = [];
    for (const name of ["Ana", "Luis", "Marta", "Nuria"]) players.push(await addPlayer(groupId, name));
    playerId = players[0];
    otherPlayerId = await addPlayer(otherGroupId, "Pablo");
    const match = must(await admin.from("matches").insert({
      group_id: groupId, created_by: member.id, team1: players.slice(0, 2), team2: players.slice(2),
      sets: [{ team1Score: 6, team2Score: 3 }, { team1Score: 6, team2Score: 4 }],
    }).select("id").single()) as { id: string };
    must(await admin.from("match_events").insert(
      ["vibora", "vibora", "bola_fuera"].map((type) => ({ match_id: match.id, player_id: playerId, type })),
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

  it.each(["story", "square"] as const)("draws a member's player in %s from the group's data, under 300 KB", async (format) => {
    const response = await request(format, groupId, playerId);
    expect(response.status).toBe(200);
    const png = new Uint8Array(await response.arrayBuffer());
    const header = new DataView(png.buffer);
    expect({ width: header.getUint32(16), height: header.getUint32(20) }).toEqual(CARD_FORMATS[format]);
    expect(png.byteLength).toBeLessThan(300 * 1024);
  });

  // The caller belongs to both groups: the player still has to be in the group the URL names.
  it("refuses a player from another group, even one of the caller's", async () => {
    expect((await request("square", groupId, otherPlayerId)).status).toBe(404);
    expect((await request("square", otherGroupId, otherPlayerId)).status).toBe(200);
  });

  it("accepts a year or a season, falls old range links back to all, and refuses 30 days", async () => {
    expect((await request("square", groupId, playerId, { period: "2026" })).status).toBe(200);
    expect((await request("square", groupId, playerId, { period: "2026-Q4" })).status).toBe(200);
    expect((await request("square", groupId, playerId, { range: "30d", since: "1" })).status).toBe(200);
    expect((await request("square", groupId, playerId, { period: "30d" })).status).toBe(400);
  });
});
