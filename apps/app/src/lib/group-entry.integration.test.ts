import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createGroup, joinGroupByCode } from "@padelaso/data/queries";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-373: creating and joining a group from the phone uses these shared
 * calls. The join RPC reports an unknown code as Postgres error P0002, which
 * the call turns into null so the app can tell it apart from a network error.
 */

const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const API = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;

let admin: SupabaseClient;
const createdUsers: string[] = [];
const createdGroups: string[] = [];

async function createUser(name: string) {
  const email = `group-entry-${name}-${run}@example.com`;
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

beforeAll(() => {
  admin = createClient(API(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
});

afterAll(async () => {
  if (!admin) return;
  for (const id of createdGroups) await admin.from("groups").delete().eq("id", id);
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe("creating and joining a group on the real stack", () => {
  it("makes the creator admin and a typed code's joiner a member", async () => {
    const creator = await createUser("creator");
    const friend = await createUser("friend");
    const group = await createGroup(creator.client, { name: `Entry ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(group.id);

    // Typed in lowercase with spaces, as people do.
    const joined = await joinGroupByCode(friend.client, ` ${group.inviteCode.toLowerCase()} `);
    expect(joined?.id).toBe(group.id);

    const { data: roles } = await admin.from("group_members").select("user_id,role").eq("group_id", group.id);
    expect(new Map(roles!.map((row) => [row.user_id, row.role]))).toEqual(new Map([
      [creator.id, "admin"],
      [friend.id, "member"],
    ]));
  });

  it("returns null for a code no group has, and for one that can't be a code", async () => {
    const someone = await createUser("someone");
    await expect(joinGroupByCode(someone.client, "ZZZZ99")).resolves.toBeNull();
    await expect(joinGroupByCode(someone.client, "no!")).resolves.toBeNull();
  });
});
