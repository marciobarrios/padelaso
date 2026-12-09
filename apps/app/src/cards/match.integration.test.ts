import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FORMATS, cardImagePath } from "@padelaso/data/cards";
import { integrationFixtures, must, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { loadMatchCard, matchCard } from "./match";

const ORIGIN = "https://padelaso.test";
const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("match-card");
const GET = cardRoute(matchCard);

let member: TestUser;
let groupId: string;
let otherGroupId: string;
let finished: string;
let live: string;
let otherGroupMatch: string;

const rosters = new Map<string, string[]>();

async function addMatch(group: string, createdBy: string, values: Record<string, unknown> = {}) {
  if (!rosters.has(group)) {
    const players = must(await admin.from("players")
      .insert(["Ana", "Bea", "Carla", "Dani"].map((name) => ({ name, emoji: "🎾", group_id: group })))
      .select("id")) as { id: string }[];
    rosters.set(group, players.map((p) => p.id));
  }
  const [a, b, c, d] = rosters.get(group)!;
  const match = must(await admin.from("matches").insert({
    team1: [a, b], team2: [c, d], sets: [{ team1Score: 6, team2Score: 3 }, { team1Score: 6, team2Score: 4 }],
    group_id: group, created_by: createdBy, date: "2026-12-09T19:00:00Z", ...values,
  }).select("id").single()) as { id: string };
  return { id: match.id, players: [a, b, c, d] };
}

const request = (group: string, match: string, format: "story" | "square" = "square") =>
  GET(new Request(`${ORIGIN}${cardImagePath({ card: "match", groupId: group, format, params: { match } })}`, {
    headers: { authorization: `Bearer ${member.jwt}` },
  }));

describe("match card", () => {
  beforeAll(async () => {
    member = await createUser("member");
    groupId = await createGroup(`Match card ${run}`, member.id, "member");
    otherGroupId = await createGroup(`Match card other ${run}`, member.id, "member");
    const played = await addMatch(groupId, member.id);
    finished = played.id;
    must(await admin.from("match_events").insert([
      { match_id: finished, player_id: played.players[0], type: "vibora", created_by: member.id },
      { match_id: finished, player_id: played.players[2], type: "cinta", created_by: member.id },
    ]));
    live = (await addMatch(groupId, member.id, { finished_at: null })).id;
    otherGroupMatch = (await addMatch(otherGroupId, member.id)).id;
  });
  afterAll(cleanup);

  beforeEach(() => {
    // Twemoji stays offline (a flat SVG stands in); the database calls go through.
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

  it("reads the match, its events and every player's rating change as the member", async () => {
    const data = await loadMatchCard(member.client, groupId, finished);
    expect(data?.events.map((e) => e.type).sort()).toEqual(["cinta", "vibora"]);
    expect(data?.ratings?.map((r) => r.points).sort()).toEqual([1, 1, 3, 3]);
    expect(data?.seasonsEnabled).toBe(true);
  });

  // WhatsApp drops link previews over ~300 KB, and a heavy image is slow to send.
  it.each(["story", "square"] as const)("draws %s at its size, under 300 KB", async (format) => {
    const response = await request(groupId, finished, format);
    expect(response.status).toBe(200);
    const png = new Uint8Array(await response.arrayBuffer());
    const header = new DataView(png.buffer);
    expect({ width: header.getUint32(16), height: header.getUint32(20) }).toEqual(CARD_FORMATS[format]);
    expect(png.byteLength).toBeLessThan(300 * 1024);
  });

  it("has no card for a match still being scored", async () => {
    expect((await request(groupId, live)).status).toBe(404);
  });

  it("has no card for another group's match, even one the caller can see there", async () => {
    expect((await request(groupId, otherGroupMatch)).status).toBe(404);
  });
});
