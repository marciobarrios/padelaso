import { getGroupElo, getGroupRatingsBefore } from "@padelaso/data/queries";
import { ratingsBefore } from "@padelaso/domain/elo";
import { eloStakes, shownEloChange } from "@padelaso/domain/elo-display";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { integrationFixtures, must, type TestUser } from "@/test/integration";

/**
 * MAR-235 on the local stack: group Elo is replayed from the matches the
 * caller can read, so the real RLS policies keep it group-scoped.
 */

const { run, admin, createUser, createGroup, cleanup } = integrationFixtures("elo");

let member: TestUser;
let stranger: TestUser;
let groupId: string;
let otherGroupId: string;

/** A group with four players and `count` matches, a/b beating c/d one day apart. */
async function seedGroup(name: string, userId: string, count: number) {
  const group = await createGroup(name, userId);
  const players = must(await admin.from("players").insert(["A", "B", "C", "D"].map((p) => (
    { name: `${p} ${run}`, emoji: p, group_id: group, created_by: userId }
  ))).select("id")) as { id: string }[];
  const [a, b, c, d] = players.map((p) => p.id);
  must(await admin.from("matches").insert(Array.from({ length: count }, (_, i) => ({
    group_id: group, created_by: userId,
    // Spans two quarters, inserted newest first.
    date: new Date(Date.UTC(2026, 8, 25) + (count - i) * 86_400_000).toISOString(),
    // The third match is a draw: ratings after it stop being whole numbers, where rounding shows (MAR-555).
    team1: [a, b], team2: [c, d], sets: [{ team1Score: 6, team2Score: count - i === 3 ? 6 : 3 }],
  }))));
  return group;
}

beforeAll(async () => {
  member = await createUser("member");
  stranger = await createUser("stranger");
  groupId = await seedGroup(`Elo ${run}`, member.id, 12);
  otherGroupId = await seedGroup(`Other ${run}`, stranger.id, 3);
});

afterAll(cleanup);

describe("group Elo on the real stack", () => {
  it("replays every match of the member's group, across quarters", async () => {
    const elo = await getGroupElo(member.client, groupId);
    expect(new Set(elo.events.map((e) => e.matchId)).size).toBe(12);
    expect(elo.ratings).toHaveLength(4);
    expect(elo.ratings.map((r) => [r.matches, r.provisional])).toEqual(Array(4).fill([12, false]));
    const [winner] = elo.ratings;
    expect(winner.rating).toBeGreaterThan(1500);
    expect(elo.events.at(-1)).toMatchObject({ k: 32, matchNumber: 12 });
  });

  it("gives a non-member nothing for another group", async () => {
    expect(await getGroupElo(stranger.client, groupId)).toEqual({ groupId, ratings: [], events: [] });
    expect(await getGroupElo(member.client, otherGroupId)).toEqual({ groupId: otherGroupId, ratings: [], events: [] });
  });

  it("keeps each group's ratings separate", async () => {
    const other = await getGroupElo(stranger.client, otherGroupId);
    expect(new Set(other.events.map((e) => e.matchId)).size).toBe(3);
    expect(other.ratings.every((r) => r.provisional && r.matches === 3)).toBe(true);
  });

  it("reads the ratings before a date as ratingsBefore does over the whole history (MAR-266)", async () => {
    const { events } = await getGroupElo(member.client, groupId);
    // Between the sixth and seventh match, and after the last one.
    for (const before of [new Date(Date.UTC(2026, 8, 25) + 6.5 * 86_400_000).toISOString(), new Date().toISOString()]) {
      expect(await getGroupRatingsBefore(member.client, groupId, before)).toMatchObject(ratingsBefore(events, before));
    }
    expect(await getGroupRatingsBefore(member.client, groupId, "2026-10-01T12:00:00.000Z"))
      .toMatchObject(Array(4).fill({ matches: 6 }));
    expect(await getGroupRatingsBefore(stranger.client, groupId, new Date().toISOString())).toEqual([]);
  });

  it("forecasts each match's stored Elo change from the ratings before it (MAR-555)", async () => {
    const { events } = await getGroupElo(member.client, groupId);
    const matches = Map.groupBy(events, (event) => event.matchId);
    expect(matches.size).toBe(12);
    for (const played of matches.values()) {
      const team = (side: 1 | 2) => played.filter((event) => event.team === side).map((event) => event.playerId);
      const stakes = eloStakes(await getGroupRatingsBefore(member.client, groupId, played[0].playedAt), team(1), team(2));
      expect(played.map((event) => stakes.get(event.playerId)![event.result])).toEqual(played.map(shownEloChange));
    }
  });
});
