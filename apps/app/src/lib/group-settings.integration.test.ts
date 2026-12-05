import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  createGroup,
  getGroupMembership,
  isGroupPermissionError,
  joinGroupByCode,
  leaveGroup,
  regenerateGroupInviteCode,
  updateGroupDetails,
} from "@padelaso/data/queries";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-375: the phone's group settings. RLS skips a non-admin's update instead
 * of failing it, so the shared call must turn that into a refusal the app can
 * explain, rather than reporting a save that never happened.
 */

const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const API = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;

let admin: SupabaseClient;
const createdUsers: string[] = [];
const createdGroups: string[] = [];

async function createUser(name: string) {
  const email = `group-settings-${name}-${run}@example.com`;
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

describe("group settings on the real stack", () => {
  it("lets only admins rename or change the code, and lets a member leave", async () => {
    const owner = await createUser("owner");
    const friend = await createUser("friend");
    const outsider = await createUser("outsider");
    const group = await createGroup(owner.client, { name: `Settings ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(group.id);
    await joinGroupByCode(friend.client, group.inviteCode);

    const seen = await getGroupMembership(friend.client, group.id);
    expect(seen?.group.inviteCode).toBe(group.inviteCode);
    expect(seen?.members).toEqual([
      { userId: owner.id, role: "admin" },
      { userId: friend.id, role: "member" },
    ]);
    await expect(getGroupMembership(outsider.client, group.id)).resolves.toBeNull();

    // A member's change is refused, not reported as saved.
    const renamed = updateGroupDetails(friend.client, group.id, { name: "Hijacked", emoji: "🔥" });
    await expect(renamed).rejects.toSatisfy(isGroupPermissionError);
    await expect(regenerateGroupInviteCode(friend.client, group.id)).rejects.toSatisfy(isGroupPermissionError);

    await expect(updateGroupDetails(owner.client, group.id, { name: "Renamed", emoji: "🔥" }))
      .resolves.toEqual({ id: group.id, name: "Renamed", emoji: "🔥" });
    const code = await regenerateGroupInviteCode(owner.client, group.id);
    expect(code).not.toBe(group.inviteCode);

    await leaveGroup(friend.client, group.id, friend.id);
    await expect(getGroupMembership(friend.client, group.id)).resolves.toBeNull();
    // Leaving never takes anyone else out.
    expect((await getGroupMembership(owner.client, group.id))?.members).toEqual([{ userId: owner.id, role: "admin" }]);
  });
});
