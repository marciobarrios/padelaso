import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { listMatches } from "@padelaso/data/queries";

// The local stack caps every response at max_rows = 1000 (supabase/config.toml).
const MATCHES = 1001;
const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);

let admin: SupabaseClient;
let member: SupabaseClient;
let userId: string;
let groupId: string;

function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

beforeAll(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, options);
  const email = `match-list-${run}@example.com`;
  const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (created.error) throw created.error;
  userId = created.data.user.id;
  member = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, options);
  const signedIn = await member.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;

  groupId = (must(await admin.from("groups")
    .insert({ name: `Match list ${run}`, emoji: "P", invite_code: `list-${run}`, created_by: userId })
    .select("id").single()) as { id: string }).id;
  must(await admin.from("group_members").insert({ group_id: groupId, user_id: userId, role: "member" }));
  const [a, b] = must(await admin.from("players")
    .insert([{ name: "Ana", emoji: "A", group_id: groupId }, { name: "Pablo", emoji: "P", group_id: groupId }])
    .select("id")) as { id: string }[];
  must(await admin.from("matches").insert(Array.from({ length: MATCHES }, (_, i) => ({
    team1: [a.id], team2: [b.id], sets: [{ team1Score: 6, team2Score: i % 5 }],
    group_id: groupId, created_by: userId,
    created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
  }))));
});

afterAll(async () => {
  if (!admin) return;
  if (groupId) {
    await admin.from("matches").delete().eq("group_id", groupId);
    await admin.from("players").delete().eq("group_id", groupId);
    await admin.from("groups").delete().eq("id", groupId);
  }
  if (userId) await admin.auth.admin.deleteUser(userId);
});

it("lists every match of a group larger than the API's row cap, newest first", async () => {
  const matches = await listMatches(member, groupId);
  expect(matches).toHaveLength(MATCHES);
  expect(new Set(matches.map((m) => m.id)).size).toBe(MATCHES);
  const created = matches.map((m) => m.createdAt);
  expect(created).toEqual([...created].sort().reverse());
});
