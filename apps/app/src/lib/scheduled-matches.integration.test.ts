import {
  cancelScheduledMatch,
  dropOutOfMatch,
  getScheduledMatchAsMember,
  getScheduledMatchInvite,
  joinGroupByScheduledMatch,
  listUpcomingMatches,
  recordScheduledMatch,
  saveScheduledMatch,
  signUpForMatch,
} from "@padelaso/data/queries";
import { afterAll, expect, it } from "vitest";
import { integrationFixtures, must } from "@/test/integration";

/**
 * MAR-795: the Data API has to join each match to scheduled_match_places, a
 * view, which only the real stack can prove. Who may read or sign up is
 * checked in pgTAP. MAR-796: RLS skips a row it refuses instead of failing, so
 * the writes have to notice. MAR-797: a match leaves the list with its result,
 * and the app tells a second result apart by the constraint's name. MAR-798: a
 * link's reads and its join depend on the names and shapes the RPCs answer with.
 */

const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("scheduled");

afterAll(cleanup);

it("lists a group's matches without a result, with who is in, who waits and the spots left", async () => {
  const member = await createUser("member");
  const group = await createGroup("Scheduled", member.id);
  const players = (must(await admin.from("players").insert(
    ["Ana", "Luis", "Marta", "Pablo"].map((name) => ({ name, emoji: "P", group_id: group })),
  ).select("id")) as { id: string }[]).map(({ id }) => id);

  const now = new Date();
  const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
  const [later, full, , started] = must(await admin.from("scheduled_matches").insert([
    { group_id: group, starts_at: inDays(5), spots: 4, place: "Club", court_number: 3, cancelled_at: null },
    { group_id: group, starts_at: inDays(2), spots: 2, place: null, court_number: null, cancelled_at: null },
    { group_id: group, starts_at: inDays(1), spots: 4, place: null, court_number: null, cancelled_at: inDays(0) },
    { group_id: group, starts_at: inDays(-1), spots: 4, place: null, court_number: null, cancelled_at: null },
    { group_id: group, starts_at: inDays(-8), spots: 4, place: null, court_number: null, cancelled_at: null },
  ]).select("id")) as { id: string }[];
  for (const player_id of players.slice(0, 3)) {
    must(await admin.from("scheduled_match_signups").insert({ scheduled_match_id: full.id, player_id }));
  }

  const list = () => listUpcomingMatches(member.client, group, now);
  expect(await list()).toMatchObject([
    { id: started.id, players: [] },
    { id: full.id, players: players.slice(0, 2), waiting: [players[2]], spotsLeft: 0 },
    { id: later.id, place: "Club", courtNumber: 3, spots: 4, players: [], waiting: [], spotsLeft: 4 },
  ]);

  const [startedMatch] = await list();
  const record = (id: string) => recordScheduledMatch(member.client, {
    id, groupId: group, userId: member.id, scheduled: startedMatch, team1: players.slice(0, 2), team2: players.slice(2),
    sets: [{ team1Score: 6, team2Score: 3 }],
  });
  const result = crypto.randomUUID();
  expect(await record(result)).toMatchObject({ status: "created" });
  // A retry of the same result, whose first answer was lost, isn't someone else's.
  expect(await record(result)).toMatchObject({ status: "created" });
  expect(await record(crypto.randomUUID())).toEqual({ status: "rejected", code: "ALREADY_RECORDED" });
  expect((await list()).map(({ id }) => id)).toEqual([full.id, later.id]);
});

// MAR-803: the + button, the phone app and assistants record without naming the scheduled match.
it.each([
  ["", -120],
  // MAR-814: Home can stay open until the agreed time, so the match goes away before it.
  [" shortly before the agreed time", 15],
])("stops asking for a result once the same four players' match is recorded on its own%s", async (_, startsInMinutes) => {
  const member = await createUser(`unlinked${startsInMinutes}`);
  const group = await createGroup("Scheduled unlinked", member.id);
  const players = (must(await admin.from("players").insert(
    ["Ana", "Luis", "Marta", "Pablo"].map((name) => ({ name, emoji: "P", group_id: group })),
  ).select("id")) as { id: string }[]).map(({ id }) => id);
  const scheduled = must(await admin.from("scheduled_matches")
    .insert({ group_id: group, starts_at: new Date(Date.now() + startsInMinutes * 60_000).toISOString() }).select("id").single()) as { id: string };
  for (const player_id of players) {
    must(await admin.from("scheduled_match_signups").insert({ scheduled_match_id: scheduled.id, player_id }));
  }
  const upcoming = async () => (await listUpcomingMatches(member.client, group)).map(({ id }) => id);
  expect(await upcoming()).toEqual([scheduled.id]);

  const recorded = must(await member.client.from("matches").insert({
    group_id: group, created_by: member.id, team1: [players[3], players[0]], team2: [players[1], players[2]],
    sets: [{ team1Score: 6, team2Score: 3 }],
  }).select("id").single()) as { id: string };
  expect(await upcoming()).toEqual([]);

  must(await member.client.from("matches").delete().eq("id", recorded.id).select("id"));
  expect(await upcoming()).toEqual([scheduled.id]);
});

it("lets the proposer edit and cancel, and refuses another member out loud", async () => {
  const [proposer, other] = await Promise.all([createUser("proposer"), createUser("other")]);
  const group = await createGroup("Scheduled writes", proposer.id, "member");
  must(await admin.from("group_members").insert({ group_id: group, user_id: other.id, role: "member" }));
  const [player] = must(await admin.from("players")
    .insert({ name: "Otro", emoji: "P", group_id: group, user_id: other.id }).select("id")) as { id: string }[];
  const upcoming = () => listUpcomingMatches(proposer.client, group);
  const details = { startsAt: new Date(Date.now() + 86_400_000).toISOString(), place: " Club ", courtNumber: 2, spots: 1 };

  await saveScheduledMatch(proposer.client, { groupId: group, details });
  const [{ id }] = await upcoming();
  // Signing up again keeps the one sign-up.
  await signUpForMatch(other.client, id, player.id);
  await signUpForMatch(other.client, id, player.id);
  expect(await upcoming()).toMatchObject([{ place: "Club", courtNumber: 2, players: [player.id], waiting: [], spotsLeft: 0 }]);
  await dropOutOfMatch(other.client, id, player.id);

  await expect(saveScheduledMatch(other.client, { groupId: group, id, details })).rejects.toThrow();
  await expect(cancelScheduledMatch(other.client, id)).rejects.toThrow();
  await saveScheduledMatch(proposer.client, { groupId: group, id, details: { ...details, place: null, spots: 3 } });
  expect(await upcoming()).toMatchObject([{ place: null, players: [], spots: 3, spotsLeft: 3 }]);

  await cancelScheduledMatch(proposer.client, id);
  expect(await upcoming()).toEqual([]);
  await expect(saveScheduledMatch(proposer.client, { groupId: group, id, details })).rejects.toThrow();
});

it("shows a match to someone with its link, who joins the group and takes a spot", async () => {
  const [owner, friend] = await Promise.all([createUser("link-owner"), createUser("link-friend")]);
  const group = await createGroup("Scheduled link", owner.id);
  const { invite_code: code } = must(await admin.from("groups")
    .update({ invite_code: `L${run.slice(0, 7).toUpperCase()}` }).eq("id", group).select("invite_code").single()) as { invite_code: string };
  await saveScheduledMatch(owner.client, {
    groupId: group, details: { startsAt: new Date(Date.now() + 86_400_000).toISOString(), place: "Club", courtNumber: null, spots: 1 },
  });
  const [{ id }] = await listUpcomingMatches(owner.client, group);

  expect(await getScheduledMatchInvite(admin, code, id, `visitor-${run}`)).toMatchObject({
    group: { name: "Scheduled link", timezone: "Europe/Madrid" }, place: "Club", spotsLeft: 1, state: "open",
  });
  expect(await getScheduledMatchAsMember(friend.client, id)).toBeNull();

  const joined = await joinGroupByScheduledMatch(friend.client, code, id, { name: "Amiga", emoji: "P" });
  expect(joined).toMatchObject({ group: { id: group }, playerId: expect.any(String), spot: "taken" });
  expect(await listUpcomingMatches(friend.client, group)).toMatchObject([{ players: [joined!.playerId], spotsLeft: 0 }]);
  expect(await getScheduledMatchAsMember(friend.client, id)).toEqual({ groupId: group, state: "open" });
});
