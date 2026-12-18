import { createGroup, joinGroupByCode, newGroupCreation } from "@padelaso/data/queries";
import { afterAll, describe, expect, it } from "vitest";
import { integrationFixtures } from "@/test/integration";

/**
 * MAR-373: creating and joining a group from the phone uses these shared
 * calls (roles are checked in pgTAP). The join RPC reports an unknown code as Postgres error P0002, which
 * the call turns into null so the app can tell it apart from a network error.
 *
 * MAR-377: a retry of the same creation (its reply was lost) reuses the invite
 * code, so it must return the group the first try made instead of a second one.
 */

const { run, admin, createUser, trackGroup, cleanup } = integrationFixtures("group-entry");

afterAll(cleanup);

describe("creating and joining a group on the real stack", () => {
  it("joins the group a typed code names", async () => {
    const creator = await createUser("creator");
    const friend = await createUser("friend");
    const group = await createGroup(creator.client, { name: `Entry ${run}`, emoji: "🎾", timezone: "Europe/Madrid" });
    trackGroup(group.id);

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
    trackGroup(first.id);

    // The reply to `first` never arrived; «Crear grupo» is tapped again.
    const retried = await createGroup(creator.client, fields, creation);
    expect(retried.id).toBe(first.id);

    // A new creation is a new group, even with the same name.
    const second = await createGroup(creator.client, fields, newGroupCreation());
    trackGroup(second.id);
    expect(second.id).not.toBe(first.id);

    const { data } = await admin.from("groups").select("id").eq("created_by", creator.id);
    expect(data).toHaveLength(2);
  });

  it("makes the creator's linked player with the group, once, when the creation is retried (MAR-541)", async () => {
    const creator = await createUser("player");
    const fields = {
      name: `Player ${run}`, emoji: "🎾", timezone: "Europe/Madrid", player: { name: "  Lucía   Prueba ", emoji: "🦊" },
    };
    const creation = newGroupCreation();
    // Both tries at the same moment, as when a timed-out one is still running.
    const [first, retried] = await Promise.all([
      createGroup(creator.client, fields, creation),
      createGroup(creator.client, fields, creation),
    ]);
    trackGroup(first.id);
    expect(retried.id).toBe(first.id);

    const { data } = await admin.from("players").select("name,emoji,user_id,created_by").eq("group_id", first.id);
    expect(data).toEqual([{ name: "Lucía Prueba", emoji: "🦊", user_id: creator.id, created_by: creator.id }]);
  });

  it("never hands someone else's group to a creation with the same key", async () => {
    const owner = await createUser("owner");
    const creation = newGroupCreation();
    const theirs = await createGroup(owner.client, { name: `Theirs ${run}`, emoji: "🎾", timezone: "Europe/Madrid" }, creation);
    trackGroup(theirs.id);

    const other = await createUser("other");
    const mine = await createGroup(other.client, { name: `Mine ${run}`, emoji: "🎾", timezone: "Europe/Madrid" }, creation);
    trackGroup(mine.id);
    expect(mine.id).not.toBe(theirs.id);
    expect(mine.createdBy).toBe(other.id);
  });
});
