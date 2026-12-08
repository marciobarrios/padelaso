import {
  createGroup,
  getGroupMembership,
  isGroupPermissionError,
  joinGroupByCode,
  leaveGroup,
  regenerateGroupInviteCode,
  updateGroupDetails,
} from "@padelaso/data/queries";
import { afterAll, describe, expect, it } from "vitest";
import { integrationFixtures } from "@/test/integration";

/**
 * MAR-375: the phone's group settings. RLS skips a non-admin's update instead
 * of failing it, so the shared call must turn that into a refusal the app can
 * explain, rather than reporting a save that never happened.
 */

const { run, createUser, trackGroup, cleanup } = integrationFixtures("group-settings");

afterAll(cleanup);

describe("group settings on the real stack", () => {
  it("lets only admins rename or change the code, and lets a member leave", async () => {
    const owner = await createUser("owner");
    const friend = await createUser("friend");
    const outsider = await createUser("outsider");
    const group = await createGroup(owner.client, { name: `Settings ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    trackGroup(group.id);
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
    await expect(regenerateGroupInviteCode(owner.client, group.id)).resolves.toEqual(expect.any(String));

    await leaveGroup(friend.client, group.id, friend.id);
    await expect(getGroupMembership(friend.client, group.id)).resolves.toBeNull();
    // Leaving never takes anyone else out.
    expect((await getGroupMembership(owner.client, group.id))?.members).toEqual([{ userId: owner.id, role: "admin" }]);
  });
});
