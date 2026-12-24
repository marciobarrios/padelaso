import type { User } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listMatches } from "@padelaso/data/queries";
import type { Group, Player } from "@padelaso/domain/types";
import { integrationFixtures, must, type TestUser } from "@/test/integration";
import { createServerSupabaseClient } from "./supabase-server";
import { wrappedBannerFor } from "./wrapped-data";

const afterResponse = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => void afterResponse.push(task),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("./supabase-server", () => ({ createServerSupabaseClient: vi.fn() }));

const { admin, createUser, createGroup, cleanup } = integrationFixtures("wrapped-banner");
const JANUARY = new Date("2027-01-10T12:00:00Z");

let member: TestUser;
let group: Group;
let me: Player;

const banner = async (matches = listMatches(member.client, group.id)) =>
  wrappedBannerFor({ id: member.id } as User, group, matches.then((list) => ({ players: [me], matches: list })), JANUARY);
const snapshots = async () =>
  must(await admin.from("wrapped_snapshots").select("snapshot").eq("group_id", group.id)) as { snapshot: { matches: unknown[] } }[];

// The final edition can't be taken again (MAR-498), and Home is usually its first read.
describe("the January banner and the group's frozen Wrapped", () => {
  beforeAll(async () => {
    member = await createUser("member");
    const id = await createGroup("Enero", member.id);
    group = { id, timezone: "Europe/Madrid" } as Group;
    const ids: string[] = [];
    for (const name of ["Ana", "Bea", "Cris", "Dani"]) {
      ids.push((must(await admin.from("players").insert({ group_id: id, name, emoji: "🦊", created_by: member.id }).select("id").single()) as { id: string }).id);
    }
    me = { id: ids[0], userId: member.id } as Player;
    // Exactly the player's minimum.
    must(await admin.from("matches").insert(Array.from({ length: 5 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 2, 1 + i, 18)).toISOString();
      return { group_id: id, created_by: member.id, team1: ids.slice(0, 2), team2: ids.slice(2), date, created_at: date, finished_at: date, sets: [{ team1Score: 6, team2Score: 2 }] };
    })).select("id"));
  });
  afterAll(cleanup);
  beforeEach(() => {
    afterResponse.length = 0;
    vi.mocked(createServerSupabaseClient).mockResolvedValue(member.client as never);
  });

  it("stores nothing when one of the freeze's reads fails", async () => {
    vi.mocked(createServerSupabaseClient).mockResolvedValue(new Proxy(member.client, {
      get(client, key) {
        if (key !== "from") return Reflect.get(client, key, client);
        return (table: string) => client.from(table === "match_events" ? "missing_table" : table);
      },
    }) as never);
    expect(await banner()).toMatchObject({ scope: "player" });
    expect(afterResponse).toHaveLength(1);
    await afterResponse[0]();
    expect(await snapshots()).toEqual([]);
  });

  it("freezes the whole year after the response, even when the page's match list failed, and then follows it", async () => {
    // server-data.ts turns a failed read into an empty list.
    expect(await banner(Promise.resolve([]))).toBeNull();
    expect(afterResponse).toHaveLength(1);
    await afterResponse[0]();
    expect((await snapshots()).map(({ snapshot }) => snapshot.matches.length)).toEqual([5]);

    // One set fewer than the minimum now, but the frozen year has five.
    const [first] = await listMatches(member.client, group.id);
    must(await admin.from("matches").delete().eq("id", first.id).select("id"));
    expect(await banner()).toEqual({ year: 2026, groupId: group.id, scope: "player" });
    expect(afterResponse).toHaveLength(1);
  });
});
