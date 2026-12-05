import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLinkedPlayer, linkPlayer } from "@padelaso/data/queries";

// MAR-307: «¿Quién eres?» links a new member to a player against real RLS.
const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const options = { auth: { persistSession: false, autoRefreshToken: false } };

let admin: SupabaseClient;
let groupId: string;
const users: Record<string, { id: string; client: SupabaseClient }> = {};
const userIds: string[] = [];

function must<T>({ data, error }: { data: T; error: unknown }): Exclude<T, null> {
  if (error) throw error;
  return data as Exclude<T, null>;
}

async function signedInUser(name: string) {
  const email = `player-link-${name}-${run}@example.com`;
  const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (created.error) throw created.error;
  userIds.push(created.data.user.id);
  // The app writes the profile on first sign-in; do the same here.
  must(await admin.from("profiles").insert({ id: created.data.user.id, display_name: name }));
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, options);
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  users[name] = { id: created.data.user.id, client };
}

async function newPlayer(name: string) {
  return must(await admin.from("players")
    .insert({ name: `${name} ${run}`, emoji: "🎾", group_id: groupId, created_by: users.organiser.id })
    .select("id").single()).id as string;
}

async function linkedUser(playerId: string) {
  return must(await admin.from("players").select("user_id").eq("id", playerId).single()).user_id as string | null;
}

beforeAll(async () => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, options);
  for (const name of ["organiser", "ana", "bea", "cleo", "outsider"]) await signedInUser(name);
  groupId = must(await admin.from("groups")
    .insert({ name: `Link ${run}`, invite_code: `L${run}`.slice(0, 8).toUpperCase(), created_by: users.organiser.id })
    .select("id").single()).id as string;
  must(await admin.from("group_members").insert([
    { group_id: groupId, user_id: users.organiser.id, role: "admin" },
    { group_id: groupId, user_id: users.ana.id, role: "member" },
    { group_id: groupId, user_id: users.bea.id, role: "member" },
    { group_id: groupId, user_id: users.cleo.id, role: "member" },
  ]));
});

afterAll(async () => {
  if (groupId) {
    // players.group_id doesn't cascade, so the players go first.
    must(await admin.from("players").delete().eq("group_id", groupId));
    must(await admin.from("groups").delete().eq("id", groupId));
  }
  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw error;
  }
});

it("lets exactly one of two members racing for the same player link it", async () => {
  const playerId = await newPlayer("Carlos");

  const results = await Promise.all([
    linkPlayer(users.ana.client, playerId, users.ana.id),
    linkPlayer(users.bea.client, playerId, users.bea.id),
  ]);

  expect(results.map((r) => r.status).sort()).toEqual(["linked", "taken"]);
  const winner = results[0].status === "linked" ? users.ana : users.bea;
  expect(await linkedUser(playerId)).toBe(winner.id);
  const profile = must(await admin.from("profiles").select("player_id").eq("id", winner.id).single());
  expect(profile.player_id).toBe(playerId);

  // Retrying the winning claim after the profile write failed repairs the profile.
  must(await admin.from("profiles").update({ player_id: null }).eq("id", winner.id));
  expect(await linkPlayer(winner.client, playerId, winner.id)).toEqual({ status: "linked", playerId });
  const repaired = must(await admin.from("profiles").select("player_id").eq("id", winner.id).single());
  expect(repaired.player_id).toBe(playerId);
});

it("never moves a linked player to someone else, not even for the member who created it", async () => {
  const playerId = await newPlayer("Dani");
  expect(await linkPlayer(users.cleo.client, playerId, users.cleo.id)).toEqual({ status: "linked", playerId });

  expect(await linkPlayer(users.organiser.client, playerId, users.organiser.id)).toEqual({ status: "taken" });
  expect(await linkedUser(playerId)).toBe(users.cleo.id);
});

it("refuses a second player for a member who already has one in the group", async () => {
  const owned = await newPlayer("Eva");
  const other = await newPlayer("Fede");
  expect((await linkPlayer(users.organiser.client, owned, users.organiser.id)).status).toBe("linked");

  expect(await linkPlayer(users.organiser.client, other, users.organiser.id)).toEqual({ status: "already_linked" });
  expect(await createLinkedPlayer(users.organiser.client,
    { name: "Duplicate", emoji: "🎾", userId: users.organiser.id, groupId })).toEqual({ status: "already_linked" });
  expect(await linkedUser(other)).toBeNull();
});

it("creates a player already linked to the member", async () => {
  const { client, id } = users.outsider;
  must(await admin.from("group_members").insert({ group_id: groupId, user_id: id }));

  const result = await createLinkedPlayer(client, { name: `Gil ${run}`, emoji: "🦊", userId: id, groupId });

  expect(result.status).toBe("linked");
  if (result.status !== "linked") return;
  expect(await linkedUser(result.playerId)).toBe(id);

  // Retrying after the profile write failed repairs the profile instead of making a second player.
  must(await admin.from("profiles").update({ player_id: null }).eq("id", id));
  expect(await createLinkedPlayer(client, { name: `Gil ${run}`, emoji: "🦊", userId: id, groupId }))
    .toEqual({ status: "already_linked" });
  const profile = must(await admin.from("profiles").select("player_id").eq("id", id).single());
  expect(profile.player_id).toBe(result.playerId);
  must(await admin.from("group_members").delete().eq("group_id", groupId).eq("user_id", id));
});

it("doesn't let someone outside the group link its players", async () => {
  const playerId = await newPlayer("Hugo");

  expect(await linkPlayer(users.outsider.client, playerId, users.outsider.id)).toEqual({ status: "taken" });
  await expect(createLinkedPlayer(users.outsider.client,
    { name: "Intruder", emoji: "🎾", userId: users.outsider.id, groupId })).rejects.toMatchObject({ code: "42501" });
  expect(await linkedUser(playerId)).toBeNull();
});
