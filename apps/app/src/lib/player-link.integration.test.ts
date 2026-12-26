import { afterAll, beforeAll, expect, it } from "vitest";
import { createLinkedPlayer, isDuplicatePlayerNameError, linkPlayer } from "@padelaso/data/queries";
import { integrationFixtures, must, type TestUser } from "@/test/integration";

// MAR-307: «¿Quién eres?» links a new member to a player against real RLS.
const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("player-link");

let groupId: string;
const users: Record<string, TestUser> = {};

async function signedInUser(name: string) {
  const user = await createUser(name);
  // The app writes the profile on first sign-in; do the same here.
  must(await admin.from("profiles").insert({ id: user.id, display_name: name }));
  users[name] = user;
}

async function newPlayer(name: string) {
  return (must(await admin.from("players")
    .insert({ name: `${name} ${run}`, emoji: "🎾", group_id: groupId, created_by: users.organiser.id })
    .select("id").single()) as { id: string }).id;
}

async function linkedUser(playerId: string) {
  return (must(await admin.from("players").select("user_id").eq("id", playerId).single()) as { user_id: string | null }).user_id;
}

beforeAll(async () => {
  for (const name of ["organiser", "ana", "bea", "cleo", "outsider"]) await signedInUser(name);
  groupId = await createGroup(`Link ${run}`, users.organiser.id);
  must(await admin.from("group_members").insert([
    { group_id: groupId, user_id: users.ana.id, role: "member" },
    { group_id: groupId, user_id: users.bea.id, role: "member" },
    { group_id: groupId, user_id: users.cleo.id, role: "member" },
  ]));
});

afterAll(cleanup);

it("lets exactly one of two members racing for the same player link it", async () => {
  const playerId = await newPlayer("Carlos");

  const results = await Promise.all([
    linkPlayer(users.ana.client, playerId, users.ana.id),
    linkPlayer(users.bea.client, playerId, users.bea.id),
  ]);

  expect(results.map((r) => r.status).sort()).toEqual(["linked", "taken"]);
  const winner = results[0].status === "linked" ? users.ana : users.bea;
  expect(await linkedUser(playerId)).toBe(winner.id);
  const profile = must(await admin.from("profiles").select("player_id").eq("id", winner.id).single()) as { player_id: string | null };
  expect(profile.player_id).toBe(playerId);

  // Retrying the winning claim after the profile write failed repairs the profile.
  must(await admin.from("profiles").update({ player_id: null }).eq("id", winner.id));
  expect(await linkPlayer(winner.client, playerId, winner.id)).toEqual({ status: "linked", playerId });
  const repaired = must(await admin.from("profiles").select("player_id").eq("id", winner.id).single()) as { player_id: string | null };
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

  expect(await linkPlayer(users.organiser.client, other, users.organiser.id)).toEqual({ status: "already_linked", playerId: owned });
  expect(await createLinkedPlayer(users.organiser.client,
    { name: "Duplicate", emoji: "🎾", userId: users.organiser.id, groupId })).toEqual({ status: "already_linked", playerId: owned });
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
    .toEqual({ status: "already_linked", playerId: result.playerId });
  const profile = must(await admin.from("profiles").select("player_id").eq("id", id).single()) as { player_id: string | null };
  expect(profile.player_id).toBe(result.playerId);
  must(await admin.from("group_members").delete().eq("group_id", groupId).eq("user_id", id));
});

it("refuses a name the group already has instead of taking it for a retry (MAR-430)", async () => {
  await newPlayer("Iker");
  await signedInUser("dora");
  must(await admin.from("group_members").insert({ group_id: groupId, user_id: users.dora.id }));

  await expect(createLinkedPlayer(users.dora.client, { name: `IKER ${run}`, emoji: "🦁", userId: users.dora.id, groupId }))
    .rejects.toSatisfy(isDuplicatePlayerNameError);
});

it("doesn't let someone outside the group link its players", async () => {
  const playerId = await newPlayer("Hugo");

  expect(await linkPlayer(users.outsider.client, playerId, users.outsider.id)).toEqual({ status: "taken" });
  await expect(createLinkedPlayer(users.outsider.client,
    { name: "Intruder", emoji: "🎾", userId: users.outsider.id, groupId })).rejects.toMatchObject({ code: "42501" });
  expect(await linkedUser(playerId)).toBeNull();
});
