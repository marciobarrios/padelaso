import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { EVENT_MAP } from "@padelaso/domain/events";
import { integrationFixtures, must } from "@/test/integration";

// MAR-69: match_events only stores the types in EVENT_MAP, current and retired.
// The database keeps its own list (match_events_type_known), so a type added to
// the domain without a migration fails here.
const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("event-vocabulary");

let member: SupabaseClient;
let memberId: string;
let matchId: string;
let playerId: string;

beforeAll(async () => {
  const user = await createUser("member");
  member = user.client;
  memberId = user.id;
  const groupId = await createGroup(`Event vocabulary ${run}`, user.id, "member");
  const [a, b] = must(await admin.from("players")
    .insert([{ name: "Ana", emoji: "A", group_id: groupId }, { name: "Pablo", emoji: "P", group_id: groupId }])
    .select("id")) as { id: string }[];
  playerId = a.id;
  matchId = (must(await admin.from("matches").insert({
    team1: [a.id], team2: [b.id], sets: [{ team1Score: 6, team2Score: 4 }], group_id: groupId, created_by: user.id,
  }).select("id").single()) as { id: string }).id;
});

afterAll(cleanup);

it("stores every event type Padelaso knows, and refuses any other, even from a direct insert", async () => {
  const types = [...EVENT_MAP.keys()];
  const event = (type: string) => ({ match_id: matchId, player_id: playerId, type, created_by: memberId });

  must(await member.from("match_events").insert(types.map(event)));
  const saved = must(await admin.from("match_events").select("type").eq("match_id", matchId)) as { type: string }[];
  expect(saved.map((e) => e.type).sort()).toEqual([...types].sort());

  const unknown = await member.from("match_events").insert(event("puntazo"));
  expect(unknown.error?.code).toBe("23514");
});
