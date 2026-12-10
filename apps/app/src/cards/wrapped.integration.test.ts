import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FORMATS, cardImagePath, type CardFormat } from "@padelaso/data/cards";
import { integrationFixtures, must, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { computeGroupWrapped, computePlayerWrapped } from "@padelaso/domain/wrapped";
import { loadWrappedInput, wrappedGroupCard, wrappedPlayerCard } from "./wrapped";

const ORIGIN = "https://padelaso.test";
const { admin, createUser, createGroup, cleanup } = integrationFixtures("wrapped-card");
const playerRoute = cardRoute(wrappedPlayerCard);
const groupRoute = cardRoute(wrappedGroupCard);
// Last year's Wrapped: its final edition, whatever today's date, with every quarter closed.
const YEAR = String(new Date().getUTCFullYear() - 1);

let member: TestUser;
let outsider: TestUser;
let groupId: string;
let playerId: string;

const get = (route: typeof playerRoute, card: string, user: TestUser, format: CardFormat, params: Record<string, string>, group = groupId) =>
  route(new Request(`${ORIGIN}${cardImagePath({ card, groupId: group, format, params: { year: YEAR, ...params } })}`, {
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
    // Ten sets, enough for the player's and the group's Wrapped.
    must(await admin.from("matches").insert(
      Array.from({ length: 10 }, (_, i) => {
        // Recorded and finished then too: the final edition leaves out what came after the year.
        const date = new Date(Date.UTC(Number(YEAR), 0, 1 + i, 18)).toISOString();
        return {
          group_id: groupId, created_by: member.id, team1: players.slice(0, 2), team2: players.slice(2),
          date, created_at: date, finished_at: date, sets: [{ team1Score: 6, team2Score: i % 3 === 0 ? 7 : 3 }],
        };
      }),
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

  // Clients can't read when a player was deleted (MAR-257): without it, a
  // player deleted in Q1 who led Q1 hid the champions the stored table has.
  it("crowns a quarter's champions without the player deleted in it", async () => {
    const group = await createGroup("Campeones", member.id);
    const ids: string[] = [];
    for (const name of ["Ana", "Bea", "Cris", "Dani", "Eli"]) {
      ids.push((must(await admin.from("players").insert({ group_id: group, name, emoji: "🦊", created_by: member.id }).select("id").single()) as { id: string }).id);
    }
    const [a, b, c, d, e] = ids;
    const at = (month: number, day: number) => new Date(Date.UTC(Number(YEAR), month, day, 18)).toISOString();
    // Q1: Dani wins all six with each partner; Ana, Bea and Cris win two each.
    const q1 = [[d, a, b, c], [d, a, b, c], [d, b, a, c], [d, b, a, c], [d, c, a, b], [d, c, a, b]].map(([p1, p2, p3, p4], i) => ({
      group_id: group, created_by: member.id, team1: [p1, p2], team2: [p3, p4], date: at(1, 1 + i), created_at: at(1, 1 + i), finished_at: at(1, 1 + i), sets: [{ team1Score: 6, team2Score: 2 }],
    }));
    must(await admin.from("matches").insert(q1).select("id"));
    // Dani was deleted in Q1: out of its table.
    must(await member.client.rpc("delete_player_atomic", { p_player_id: d }));
    must(await admin.from("players").update({ deleted_at: at(1, 20) }).eq("id", d).select("id"));
    // One more Q1 set (it refreshes Q1's stored table: Ana and Bea lead it) and enough Q3 sets for the group's Wrapped.
    const more = [at(1, 25), ...[1, 2, 3, 4].map((day) => at(6, day))].map((date) => ({
      group_id: group, created_by: member.id, team1: [a, b], team2: [c, e], date, created_at: date, finished_at: date, sets: [{ team1Score: 6, team2Score: 2 }],
    }));
    must(await admin.from("matches").insert(more).select("id"));

    const response = await get(groupRoute, "wrapped-group", member, "story", { slide: "champions" }, group);
    expect(response.status).toBe(200);
  });

  // MAR-498: from 1 January the final edition is stored on its first read, so
  // a set corrected or deleted afterwards changes nobody's Wrapped.
  it("keeps the final Wrapped as first read when a set is corrected or deleted later, while the live one follows", async () => {
    const group = await createGroup("Congelado", member.id);
    const ids: string[] = [];
    for (const name of ["Ana", "Bea", "Cris", "Dani"]) {
      ids.push((must(await admin.from("players").insert({ group_id: group, name, emoji: "🦊", created_by: member.id }).select("id").single()) as { id: string }).id);
    }
    const sets = must(await admin.from("matches").insert(Array.from({ length: 11 }, (_, i) => {
      const date = new Date(Date.UTC(Number(YEAR), 2, 1 + i, 18)).toISOString();
      return { group_id: group, created_by: member.id, team1: ids.slice(0, 2), team2: ids.slice(2), date, created_at: date, finished_at: date, sets: [{ team1Score: 6, team2Score: 2 }] };
    })).select("id")) as { id: string }[];
    const december = new Date(Date.UTC(Number(YEAR), 11, 15, 12));
    const read = async (now?: Date) => {
      const input = (await loadWrappedInput(member.client, group, Number(YEAR), now))!;
      return { group: computeGroupWrapped(input), player: computePlayerWrapped({ ...input, playerId: ids[0] }) };
    };
    const snapshots = async () => must(await admin.from("wrapped_snapshots").select("year").eq("group_id", group)) as { year: number }[];

    const liveBefore = await read(december);
    expect(liveBefore.group.edition).toBe("live");
    expect(await snapshots()).toEqual([]);
    const finalBefore = await read();
    expect(finalBefore.group.edition).toBe("final");
    expect(await snapshots()).toEqual([{ year: Number(YEAR) }]);
    // No account ids: deleting an account clears them from the tables, never from here.
    const stored = JSON.stringify(must(await admin.from("wrapped_snapshots").select("snapshot").eq("group_id", group)));
    expect(stored).not.toContain(member.id);

    // In January: one set's score is corrected, another set is deleted.
    must(await admin.from("matches").update({ sets: [{ team1Score: 2, team2Score: 6 }], results_corrected_at: new Date().toISOString() }).eq("id", sets[0].id).select("id"));
    must(await admin.from("matches").delete().eq("id", sets[1].id).select("id"));

    const liveAfter = await read(december);
    expect(liveAfter.group).not.toEqual(liveBefore.group);
    expect(liveAfter.player).not.toEqual(liveBefore.player);
    expect(await read()).toEqual(finalBefore);
  });

  // A player who asked not to be named in the group's slides (MAR-496) isn't named in their images either.
  it("reads who opted out of the group's slides", async () => {
    must(await admin.from("wrapped_opt_outs").insert({ player_id: playerId, group_id: groupId }).select("player_id"));
    const input = await loadWrappedInput(member.client, groupId, Number(YEAR));
    expect([...(input?.excludedPlayers ?? [])]).toEqual([playerId]);
  });
});
