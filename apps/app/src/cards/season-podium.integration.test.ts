import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cardImagePath } from "@padelaso/data/cards";
import { setGroupSeasonsEnabled } from "@padelaso/data/queries";
import { getSeasonKey } from "@padelaso/domain/seasons";
import { integrationFixtures, must, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { seasonPodiumCard } from "./season-podium";

/**
 * MAR-479 on the local stack: the podium card reads the same stored seasons,
 * standings and awards as the Temporada tab, as the caller (RLS), and isn't
 * served for a group with seasons switched off.
 */

const { admin, createUser, createGroup, cleanup } = integrationFixtures("podium-card");
const GET = cardRoute(seasonPodiumCard);
const season = getSeasonKey(new Date(), "Europe/Madrid");

let member: TestUser;
let groupId: string;

const request = (key: string) =>
  GET(new Request(`https://padelaso.test${cardImagePath({ card: "season-podium", groupId, format: "square", params: { season: key } })}`, {
    headers: { authorization: `Bearer ${member.jwt}` },
  }));

describe("season podium card", () => {
  beforeAll(async () => {
    member = await createUser("member");
    groupId = await createGroup("Podium card", member.id);
    const players = must(await admin.from("players")
      .insert(["Ana", "Bea", "Carlos", "Dani"].map((name) => ({ group_id: groupId, name, emoji: "🎾", created_by: member.id })))
      .select("id")) as { id: string }[];
    const date = new Date(Date.now() - 60_000).toISOString();
    must(await admin.from("matches").insert({
      group_id: groupId, created_by: member.id, date, finished_at: date,
      team1: [players[0].id, players[1].id], team2: [players[2].id, players[3].id],
      sets: [{ team1Score: 6, team2Score: 3 }],
    }));
  });
  afterAll(cleanup);

  beforeEach(() => {
    // Twemoji stays offline: a flat circle stands in for each emoji.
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

  it("draws the live season's provisional podium for a member", async () => {
    const response = await request(season);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
  });

  it("answers 404 for a season nobody played and once seasons are off", async () => {
    expect((await request("2001-Q1")).status).toBe(404);
    await setGroupSeasonsEnabled(member.client, groupId, false);
    expect((await request(season)).status).toBe(404);
  });

  it("refuses a malformed season", async () => {
    expect((await request("2026-Q5")).status).toBe(400);
  });
});
