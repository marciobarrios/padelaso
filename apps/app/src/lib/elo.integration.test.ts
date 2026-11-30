import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getGroupElo } from "@padelaso/data/queries";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-235 on the local stack: group Elo is replayed from the matches the
 * caller can read, so the real RLS policies keep it group-scoped.
 */

const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const API = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;

let admin: SupabaseClient;
let member: { id: string; client: SupabaseClient };
let stranger: { id: string; client: SupabaseClient };
let groupId: string;
let otherGroupId: string;
const createdUsers: string[] = [];

function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

async function createUser(name: string) {
  const email = `elo-${name}-${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  createdUsers.push(data.user.id);
  const client = createClient(API(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const session = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (session.error) throw session.error;
  return { id: data.user.id, client };
}

/** A group with four players and `count` matches, a/b beating c/d one day apart. */
async function seedGroup(name: string, userId: string, count: number) {
  const group = must(await admin.from("groups")
    .insert({ name, emoji: "E", invite_code: `${name.slice(0, 2)}${run}`.slice(0, 8), created_by: userId })
    .select("id").single()) as { id: string };
  must(await admin.from("group_members").insert({ group_id: group.id, user_id: userId, role: "admin" }));
  const players = must(await admin.from("players").insert(["A", "B", "C", "D"].map((p) => (
    { name: `${p} ${run}`, emoji: p, group_id: group.id, created_by: userId }
  ))).select("id")) as { id: string }[];
  const [a, b, c, d] = players.map((p) => p.id);
  must(await admin.from("matches").insert(Array.from({ length: count }, (_, i) => ({
    group_id: group.id, created_by: userId,
    // Spans two quarters, inserted newest first.
    date: new Date(Date.UTC(2026, 8, 25) + (count - i) * 86_400_000).toISOString(),
    team1: [a, b], team2: [c, d], sets: [{ team1Score: 6, team2Score: 3 }],
  }))));
  return group.id;
}

beforeAll(async () => {
  admin = createClient(API(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  member = await createUser("member");
  stranger = await createUser("stranger");
  groupId = await seedGroup(`Elo ${run}`, member.id, 12);
  otherGroupId = await seedGroup(`Other ${run}`, stranger.id, 3);
});

afterAll(async () => {
  if (!admin) return;
  for (const id of [groupId, otherGroupId].filter(Boolean)) {
    await admin.from("matches").delete().eq("group_id", id);
    await admin.from("players").delete().eq("group_id", id);
    await admin.from("groups").delete().eq("id", id);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe("group Elo on the real stack", () => {
  it("replays every match of the member's group, across quarters", async () => {
    const elo = await getGroupElo(member.client, groupId);
    expect(new Set(elo.events.map((e) => e.matchId)).size).toBe(12);
    expect(elo.ratings).toHaveLength(4);
    expect(elo.ratings.map((r) => [r.matches, r.provisional])).toEqual(Array(4).fill([12, false]));
    const [winner] = elo.ratings;
    expect(winner.rating).toBeGreaterThan(1500);
    expect(elo.events.at(-1)).toMatchObject({ k: 32, matchNumber: 12 });
  });

  it("gives a non-member nothing for another group", async () => {
    expect(await getGroupElo(stranger.client, groupId)).toEqual({ groupId, ratings: [], events: [] });
    expect(await getGroupElo(member.client, otherGroupId)).toEqual({ groupId: otherGroupId, ratings: [], events: [] });
  });

  it("keeps each group's ratings separate", async () => {
    const other = await getGroupElo(stranger.client, otherGroupId);
    expect(new Set(other.events.map((e) => e.matchId)).size).toBe(3);
    expect(other.ratings.every((r) => r.provisional && r.matches === 3)).toBe(true);
  });
});
