import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createGroup, joinGroupByCode, newGroupCreation } from "@padelaso/data/queries";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-373: creating and joining a group from the phone uses these shared
 * calls (roles are checked in pgTAP). The join RPC reports an unknown code as Postgres error P0002, which
 * the call turns into null so the app can tell it apart from a network error.
 *
 * MAR-377: a retry of the same creation (its reply was lost) reuses the invite
 * code, so it must return the group the first try made instead of a second one.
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
  it("joins the group a typed code names", async () => {
    const creator = await createUser("creator");
    const friend = await createUser("friend");
    const group = await createGroup(creator.client, { name: `Entry ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(group.id);

    // Typed in lowercase with spaces, as people do.
    const joined = await joinGroupByCode(friend.client, ` ${group.inviteCode.toLowerCase()} `);
    expect(joined?.id).toBe(group.id);
  });

  it("returns null for a code no group has, and for one that can't be a code", async () => {
    const someone = await createUser("someone");
    await expect(joinGroupByCode(someone.client, "ZZZZ99")).resolves.toBeNull();
    await expect(joinGroupByCode(someone.client, "no!")).resolves.toBeNull();
  });

  it("returns the group a lost reply already created when the same creation is retried", async () => {
    const creator = await createUser("retry");
    const fields = { name: `Retry ${run}`, emoji: "🎾", timezone: "Europe/Madrid" };
    const creation = newGroupCreation();
    const first = await createGroup(creator.client, fields, creation);
    createdGroups.push(first.id);

    // The reply to `first` never arrived; «Crear grupo» is tapped again.
    const retried = await createGroup(creator.client, fields, creation);
    expect(retried.id).toBe(first.id);

    // A new creation is a new group, even with the same name.
    const second = await createGroup(creator.client, fields, newGroupCreation());
    createdGroups.push(second.id);
    expect(second.id).not.toBe(first.id);

    const { data } = await admin.from("groups").select("id").eq("created_by", creator.id);
    expect(data).toHaveLength(2);
  });

  it("picks another code when the creation's code belongs to someone else's group", async () => {
    const owner = await createUser("owner");
    const taken = await createGroup(owner.client, { name: `Taken ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(taken.id);

    const other = await createUser("other");
    const creation = { inviteCode: taken.inviteCode };
    const mine = await createGroup(other.client, { name: `Mine ${run}`, emoji: "🎾", timezone: "Europe/Madrid" }, creation);
    createdGroups.push(mine.id);
    expect(mine.id).not.toBe(taken.id);
    expect(mine.createdBy).toBe(other.id);
    expect(creation.inviteCode).toBe(mine.inviteCode);
  });
});
