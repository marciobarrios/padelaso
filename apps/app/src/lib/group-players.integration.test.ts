import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  createGroup,
  createGroupPlayer,
  isDuplicatePlayerNameError,
  isGroupPermissionError,
  joinGroupByCode,
  linkPlayer,
  listGroupPlayers,
  saveGroupPlayer,
  saveTypedPlayers,
  updateGroupPlayer,
} from "@padelaso/data/queries";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-376: the phone's players screens. RLS skips an edit the caller may not
 * make instead of failing it, so the shared call must turn that into a refusal
 * the app can explain, rather than reporting a save that never happened.
 */

const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const API = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;

let admin: SupabaseClient;
const createdUsers: string[] = [];
const createdGroups: string[] = [];

async function createUser(name: string) {
  const email = `group-players-${name}-${run}@example.com`;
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
  for (const id of createdGroups) {
    await admin.from("players").delete().eq("group_id", id);
    await admin.from("groups").delete().eq("id", id);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe("group players on the real stack", () => {
  it("lets members add players, and edit only those the database allows", async () => {
    const owner = await createUser("owner");
    const friend = await createUser("friend");
    const outsider = await createUser("outsider");
    const group = await createGroup(owner.client, { name: `Players ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(group.id);
    await joinGroupByCode(friend.client, group.inviteCode);

    const lucia = await createGroupPlayer(friend.client, { groupId: group.id, userId: friend.id, name: "Lucía", emoji: "🦊" });
    expect(lucia).toEqual({ id: expect.any(String), name: "Lucía", emoji: "🦊", userId: null, createdBy: friend.id });
    // Another member sees it at once.
    expect(await listGroupPlayers(owner.client, group.id)).toEqual([lucia]);
    await expect(createGroupPlayer(outsider.client, { groupId: group.id, userId: outsider.id, name: "Intruso", emoji: "👻" }))
      .rejects.toSatisfy(isGroupPermissionError);
    await expect(listGroupPlayers(outsider.client, group.id)).resolves.toEqual([]);

    // Unlinked: any member may fix the name.
    await expect(updateGroupPlayer(owner.client, lucia.id, { name: "Lucía M.", emoji: "🦁" }))
      .resolves.toMatchObject({ name: "Lucía M.", emoji: "🦁" });

    // Linked to the owner: its creator and the owner may edit it, nobody else.
    const mine = await createGroupPlayer(friend.client, { groupId: group.id, userId: friend.id, name: "Owner", emoji: "😎" });
    expect(await linkPlayer(owner.client, mine.id, owner.id)).toEqual({ status: "linked", playerId: mine.id });
    const stranger = await createUser("stranger");
    await joinGroupByCode(stranger.client, group.inviteCode);
    await expect(updateGroupPlayer(stranger.client, mine.id, { name: "Hijacked", emoji: "🔥" }))
      .rejects.toSatisfy(isGroupPermissionError);
    await expect(updateGroupPlayer(outsider.client, mine.id, { name: "Hijacked", emoji: "🔥" }))
      .rejects.toSatisfy(isGroupPermissionError);
    await expect(updateGroupPlayer(friend.client, mine.id, { name: "Owner R.", emoji: "😎" }))
      .resolves.toMatchObject({ name: "Owner R.", userId: owner.id });
    await expect(updateGroupPlayer(owner.client, mine.id, { name: "Owner", emoji: "🏆" }))
      .resolves.toMatchObject({ name: "Owner", emoji: "🏆" });

    // MAR-415: the save both apps use says why the database refused it, instead of reporting a save.
    await expect(saveGroupPlayer(stranger.client, { groupId: group.id, userId: stranger.id, player: mine, name: "Hijacked", emoji: "🔥" }))
      .resolves.toBe("notAllowed");
    await expect(saveGroupPlayer(outsider.client, { groupId: group.id, userId: outsider.id, name: "Intruso", emoji: "👻" }))
      .resolves.toBe("notMember");
  });

  it("keeps one player per name when two members save it at the same moment (MAR-430)", async () => {
    const owner = await createUser("racer-a");
    const friend = await createUser("racer-b");
    const group = await createGroup(owner.client, { name: `Race ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(group.id);
    await joinGroupByCode(friend.client, group.inviteCode);

    const saves = await Promise.allSettled([
      createGroupPlayer(owner.client, { groupId: group.id, userId: owner.id, name: "Lucía", emoji: "🦊" }),
      createGroupPlayer(friend.client, { groupId: group.id, userId: friend.id, name: "lucia", emoji: "🦁" }),
    ]);
    expect(saves.filter((save) => save.status === "fulfilled")).toHaveLength(1);
    const refused = saves.find((save) => save.status === "rejected");
    expect(isDuplicatePlayerNameError(refused?.reason)).toBe(true);

    // A refusal for another reason isn't reported as a duplicate name.
    await expect(createGroupPlayer(friend.client, { groupId: randomUUID(), userId: friend.id, name: "Lucía", emoji: "🦊" }))
      .rejects.not.toSatisfy(isDuplicatePlayerNameError);
  });

  it("saves the players typed into a match once, under the name someone else may have added meanwhile (MAR-547)", async () => {
    const owner = await createUser("typist");
    const friend = await createUser("typist-friend");
    const outsider = await createUser("typist-outsider");
    const group = await createGroup(owner.client, { name: `Typed ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    createdGroups.push(group.id);
    await joinGroupByCode(friend.client, group.inviteCode);
    const lucia = await createGroupPlayer(friend.client, { groupId: group.id, userId: friend.id, name: "Lucía", emoji: "🦊" });

    const typed = [
      { id: randomUUID(), name: "Marta", emoji: "😎" },
      { id: randomUUID(), name: "lucia", emoji: "🦁" },
    ];
    const request = { groupId: group.id, userId: owner.id, typed };
    await expect(saveTypedPlayers(outsider.client, { ...request, userId: outsider.id })).rejects.toSatisfy(isGroupPermissionError);
    expect(await listGroupPlayers(owner.client, group.id)).toEqual([lucia]);

    // The second save is the retry after the match itself failed.
    for (let attempt = 0; attempt < 2; attempt++) {
      const savedId = await saveTypedPlayers(owner.client, request);
      expect([typed[0].id, typed[1].id, lucia.id].map(savedId)).toEqual([typed[0].id, lucia.id, lucia.id]);
      // Linked to no account, so whoever it is can claim the player later.
      expect(await listGroupPlayers(owner.client, group.id)).toEqual([
        lucia,
        { ...typed[0], userId: null, createdBy: owner.id },
      ]);
    }
  });
});
