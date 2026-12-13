import {
  createGroup,
  deleteGroup,
  getGroupMembership,
  isGroupPermissionError,
  isLastAdminError,
  joinGroupByCode,
  leaveGroup,
  regenerateGroupInviteCode,
  removeGroupMember,
  setGroupMemberRole,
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

  // MAR-396: the apps tell these refusals apart by the shared calls' error checks (rules: pgTAP).
  it("reports a non-admin's and a last admin's member changes as refusals", async () => {
    const owner = await createUser("role-owner");
    const friend = await createUser("role-friend");
    const group = await createGroup(owner.client, { name: `Roles ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    trackGroup(group.id);
    await joinGroupByCode(friend.client, group.inviteCode);

    await expect(removeGroupMember(friend.client, group.id, owner.id)).rejects.toSatisfy(isGroupPermissionError);
    await expect(setGroupMemberRole(owner.client, group.id, owner.id, "member")).rejects.toSatisfy(isLastAdminError);
  });

  // MAR-397: RLS skips a non-admin's delete; the shared call must report it, and the group must stay.
  it("lets only an admin delete the group", async () => {
    const owner = await createUser("delete-owner");
    const friend = await createUser("delete-friend");
    const group = await createGroup(owner.client, { name: `Delete ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    trackGroup(group.id);
    await joinGroupByCode(friend.client, group.inviteCode);

    await expect(deleteGroup(friend.client, group.id)).rejects.toSatisfy(isGroupPermissionError);
    await expect(getGroupMembership(owner.client, group.id)).resolves.not.toBeNull();

    await deleteGroup(owner.client, group.id);
    await expect(getGroupMembership(owner.client, group.id)).resolves.toBeNull();
    await expect(getGroupMembership(friend.client, group.id)).resolves.toBeNull();
  });
});
