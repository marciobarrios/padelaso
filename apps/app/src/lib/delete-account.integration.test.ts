import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { listGroupsOnlyMine } from "@padelaso/data/queries";
import { deleteAccount } from "./delete-account";

// MAR-409: Settings lists the groups deleting the account deletes, and the
// server deletes the account through the database and the Auth admin API.
const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const options = { auth: { persistSession: false, autoRefreshToken: false } };

let admin: SupabaseClient;
const userIds: string[] = [];
const groupIds: string[] = [];

async function signedInUser(name: string) {
  const email = `delete-${name}-${run}@example.com`;
  const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (created.error) throw created.error;
  userIds.push(created.data.user.id);
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, options);
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  return { client, id: created.data.user.id };
}

async function createGroup(client: SupabaseClient, name: string) {
  const { data, error } = await client.rpc("create_group", {
    group_name: `${name} ${run}`,
    group_emoji: "🎾",
    group_timezone: "Europe/Madrid",
    group_creation_key: randomUUID(),
  });
  if (error) throw error;
  groupIds.push((data as { id: string }).id);
  return data as { id: string; invite_code: string };
}

beforeAll(() => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, options);
});

afterAll(async () => {
  for (const id of userIds) await admin.auth.admin.deleteUser(id);
  await admin.from("groups").delete().in("id", groupIds);
});

it("deletes the account, its solo groups and its sessions, and hands shared groups over", async () => {
  const leaver = await signedInUser("leaver");
  const friend = await signedInUser("friend");
  const solo = await createGroup(leaver.client, "Solo");
  const shared = await createGroup(leaver.client, "Shared");
  const joined = await friend.client.rpc("join_group_by_code", { code: shared.invite_code });
  if (joined.error) throw joined.error;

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
