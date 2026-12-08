import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, expect, it } from "vitest";
import { listGroupsOnlyMine } from "@padelaso/data/queries";
import { DELETE } from "@/app/api/native/v1/account/route";
import { integrationFixtures, must } from "@/test/integration";
import { deleteAccount } from "./delete-account";

// MAR-409: Settings lists the groups deleting the account deletes, and the
// server deletes the account through the database and the Auth admin API.
const { run, admin, createUser, trackGroup, cleanup } = integrationFixtures("delete");

/** A group the user creates in the app, so they are its admin. */
async function createGroup(client: SupabaseClient, name: string) {
  const group = must(await client.rpc("create_group", {
    group_name: `${name} ${run}`,
    group_emoji: "🎾",
    group_timezone: "Europe/Madrid",
    group_creation_key: randomUUID(),
  })) as { id: string; invite_code: string };
  trackGroup(group.id);
  return group;
}

afterAll(cleanup);

it("deletes the account, its solo groups and its sessions, and hands shared groups over", async () => {
  const leaver = await createUser("leaver");
  const friend = await createUser("friend");
  const solo = await createGroup(leaver.client, "Solo");
  const shared = await createGroup(leaver.client, "Shared");
  must(await friend.client.rpc("join_group_by_code", { code: shared.invite_code }));

  expect((await listGroupsOnlyMine(leaver.client, leaver.id)).map((group) => group.id)).toEqual([solo.id]);

  expect(await deleteAccount(leaver.id, [])).toBe("groupsChanged");
  expect(await deleteAccount(leaver.id, [solo.id])).toBe("deleted");

  expect((await admin.auth.admin.getUserById(leaver.id)).error).not.toBeNull();
  expect((await leaver.client.auth.refreshSession()).error).not.toBeNull();

  const groups = await admin.from("groups").select("id").in("id", [solo.id, shared.id]);
  expect(groups.data).toEqual([{ id: shared.id }]);
  const admins = await admin.from("group_members").select("user_id").eq("group_id", shared.id).eq("role", "admin");
  expect(admins.data).toEqual([{ user_id: friend.id }]);
});

// MAR-421: the iOS and Android app deletes the account through this route.
function deleteRequest(groupIds: string[], token?: string) {
  return DELETE(new Request("https://padelaso.test/api/native/v1/account", {
    method: "DELETE",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ groupIds }),
  }));
}

it("deletes the account from the app with its own session, and that session stops working", async () => {
  const leaver = await createUser("app-leaver");
  const solo = await createGroup(leaver.client, "App solo");

  expect((await deleteRequest([solo.id])).status).toBe(401);
  const changed = await deleteRequest([], leaver.jwt);
  expect([changed.status, await changed.json()]).toEqual([409, { result: "groupsChanged" }]);

  const deleted = await deleteRequest([solo.id], leaver.jwt);
  expect([deleted.status, await deleted.json()]).toEqual([200, { result: "deleted" }]);
  expect((await admin.auth.admin.getUserById(leaver.id)).error).not.toBeNull();
  expect((await leaver.client.auth.refreshSession()).error).not.toBeNull();
  expect((await admin.from("groups").select("id").eq("id", solo.id)).data).toEqual([]);
});

it("refuses a token whose session was signed out", async () => {
  const user = await createUser("signed-out");
  const signedOut = await user.client.auth.signOut();
  if (signedOut.error) throw signedOut.error;
  expect((await deleteRequest([], user.jwt)).status).toBe(401);
  expect((await admin.auth.admin.getUserById(user.id)).error).toBeNull();
});
