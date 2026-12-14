import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { listGroupMatchEvents, listGroupMatchVotes, listMatches, listPlayerMatchEvents, listPlayerMatches } from "@padelaso/data/queries";
import { integrationFixtures, must } from "@/test/integration";

// The local stack caps every response at max_rows = 1000 (supabase/config.toml).
const MATCHES = 1001;
const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("match-list");

let member: SupabaseClient;
let groupId: string;
let playerId: string;

beforeAll(async () => {
  const user = await createUser("member");
  member = user.client;
  groupId = await createGroup(`Match list ${run}`, user.id, "member");
  const [a, b] = must(await admin.from("players")
    .insert([{ name: "Ana", emoji: "A", group_id: groupId }, { name: "Pablo", emoji: "P", group_id: groupId }])
    .select("id")) as { id: string }[];
  playerId = a.id;
  const matches = must(await admin.from("matches").insert(Array.from({ length: MATCHES }, (_, i) => ({
    team1: [a.id], team2: [b.id], sets: [{ team1Score: 6, team2Score: i % 5 }],
    group_id: groupId, created_by: user.id,
    created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
  }))).select("id")) as { id: string }[];
  // One event and one vote per match, all at the same instant: only the id
  // tie-break keeps the pages from skipping or repeating rows (MAR-248).
  const at = new Date(Date.UTC(2026, 0, 1)).toISOString();
  must(await admin.from("match_events").insert(matches.map((m) => ({
    match_id: m.id, player_id: a.id, type: "ace", created_by: user.id, created_at: at,
  }))));
  must(await admin.from("match_votes").insert(matches.map((m) => ({
    match_id: m.id, voter_player_id: a.id, voted_for_player_id: b.id, vote_type: "mvp", created_at: at,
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

it("lists every event and vote of a group larger than the API's row cap", async () => {
  const [events, votes] = await Promise.all([listGroupMatchEvents(member, groupId), listGroupMatchVotes(member, groupId)]);
  expect(new Set(events.map((e) => e.id)).size).toBe(MATCHES);
  expect(new Set(votes.map((v) => v.id)).size).toBe(MATCHES);
  expect(events).toHaveLength(MATCHES);
  expect(votes).toHaveLength(MATCHES);
});

it("lists every match and event of a player past the API's row cap (MAR-488)", async () => {
  const [matches, events] = await Promise.all([listPlayerMatches(member, playerId), listPlayerMatchEvents(member, playerId)]);
  expect(new Set(matches.map((m) => m.id)).size).toBe(MATCHES);
  expect(new Set(events.map((e) => e.id)).size).toBe(MATCHES);
  expect(matches).toHaveLength(MATCHES);
  expect(events).toHaveLength(MATCHES);
});
