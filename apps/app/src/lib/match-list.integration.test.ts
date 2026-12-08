import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { listMatches } from "@padelaso/data/queries";
import { integrationFixtures, must } from "@/test/integration";

// The local stack caps every response at max_rows = 1000 (supabase/config.toml).
const MATCHES = 1001;
const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("match-list");

let member: SupabaseClient;
let groupId: string;

beforeAll(async () => {
  const user = await createUser("member");
  member = user.client;
  groupId = await createGroup(`Match list ${run}`, user.id, "member");
  const [a, b] = must(await admin.from("players")
    .insert([{ name: "Ana", emoji: "A", group_id: groupId }, { name: "Pablo", emoji: "P", group_id: groupId }])
    .select("id")) as { id: string }[];
  must(await admin.from("matches").insert(Array.from({ length: MATCHES }, (_, i) => ({
    team1: [a.id], team2: [b.id], sets: [{ team1Score: 6, team2Score: i % 5 }],
    group_id: groupId, created_by: user.id,
    created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
  }))));
});

afterAll(cleanup);

it("lists every match of a group larger than the API's row cap, newest first", async () => {
  const matches = await listMatches(member, groupId);
  expect(matches).toHaveLength(MATCHES);
  expect(new Set(matches.map((m) => m.id)).size).toBe(MATCHES);
  const created = matches.map((m) => m.createdAt);
  expect(created).toEqual([...created].sort().reverse());
});
