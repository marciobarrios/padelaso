import assert from "node:assert/strict";
import { test } from "node:test";
import { readGroupElo, readGroupSeason, readGroupStats, settleGroupLoad } from "../src/competition/group-load.ts";

const group = { id: "g", name: "Martes", emoji: "🎾" };
const rating = (playerId, value) => ({ playerId, rating: value, matches: 12, provisional: false, lastMatchId: "m2" });
const eloEvent = (playerId, sequence, before, after) => ({
  matchId: `m${sequence + 1}`,
  playerId,
  playedAt: `2026-10-0${sequence + 1}T18:00:00.000Z`,
  sequence,
  team: playerId === "ana" ? 1 : 2,
  result: playerId === "ana" ? "win" : "loss",
  actual: playerId === "ana" ? 1 : 0,
  teamRating: before,
  opponentRating: 3000 - before,
  expected: 0.5,
  k: 32,
  provisional: true,
  matchNumber: sequence + 1,
  ratingBefore: before,
  ratingAfter: after,
  delta: after - before,
});
const elo = {
  groupId: "g",
  ratings: [rating("ana", 1532), rating("bea", 1468)],
  events: [eloEvent("ana", 0, 1500, 1516), eloEvent("bea", 0, 1500, 1484), eloEvent("ana", 1, 1516, 1532), eloEvent("bea", 1, 1484, 1468)],
};
const reads = (overrides = {}) => ({
  member: async () => ({ ...group, seasonsEnabled: true, timezone: "Europe/Madrid" }),
  players: async () => [],
  elo: async () => elo,
  ...overrides,
});

test("the Elo screens read the group with its season settings, the players and the rating history", async () => {
  // Every rating and every rating event reaches the screens (MAR-336), compared with a copy taken first.
  const expected = structuredClone({ group, seasons: { seasonsEnabled: true, timezone: "Europe/Madrid" }, players: [], elo });
  assert.deepEqual(await readGroupElo(reads()), expected);
});

test("a non-member is missing even when the other reads fail first", async () => {
  let release;
  const member = new Promise((resolve) => (release = resolve));
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const result = readGroupElo(
      reads({
        member: () => member,
        players: async () => {
          throw new Error("permission denied");
        },
        elo: async () => {
          throw new Error("permission denied");
        },
      }),
    );
    await new Promise((resolve) => setImmediate(resolve));
    release(null);
    assert.equal(await result, null);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("a member's failed read fails the load", async () => {
  await assert.rejects(
    readGroupElo(reads({ players: async () => Promise.reject(new Error("offline")) })),
    /offline/,
  );
});

test("a load settles as ready, missing or failed", () => {
  assert.deepEqual(settleGroupLoad({ status: "loading" }, { data: { n: 1 } }), {
    status: "ready",
    data: { n: 1 },
    stale: false,
  });
  assert.deepEqual(settleGroupLoad({ status: "loading" }, { data: null }), { status: "missing" });
  assert.deepEqual(settleGroupLoad({ status: "loading" }, { error: new Error("offline") }), { status: "failed" });
});

test("a failed refresh keeps the data on screen and marks it stale", () => {
  const ready = { status: "ready", data: { n: 1 }, stale: false };
  assert.deepEqual(settleGroupLoad(ready, { error: new Error("offline") }), { ...ready, stale: true });
  // A later successful refresh clears the stale mark.
  assert.deepEqual(settleGroupLoad({ ...ready, stale: true }, { data: { n: 2 } }), {
    status: "ready",
    data: { n: 2 },
    stale: false,
  });
});

// The season screen (MAR-336): standings, Elo and awards read through @padelaso/data
// must reach the screen unchanged, or the Temporada tab shows an empty season.
const players = [
  { id: "ana", name: "Ana", emoji: "🦊", userId: null },
  { id: "bea", name: "Bea", emoji: "🐙", userId: null },
];
const standing = (playerId, rank, points) => ({
  playerId,
  rank,
  matches: 2,
  wins: rank === 1 ? 2 : 0,
  draws: 0,
  losses: rank === 1 ? 0 : 2,
  points,
  winRate: rank === 1 ? 1 : 0,
  gamesFor: rank === 1 ? 12 : 4,
  gamesAgainst: rank === 1 ? 4 : 12,
});
const tables = [
  { season: "2026-Q3", standings: [standing("ana", 1, 6), standing("bea", 2, 0)], leaders: ["ana"] },
  { season: "2026-Q4", standings: [standing("bea", 1, 3), standing("ana", 2, 0)], leaders: ["bea"] },
];
const award = (award, playerId, evidence) => ({
  award,
  playerId,
  weekStart: null,
  evidence,
  grantedAt: "2026-10-02T18:05:00.000Z",
});
const awards = [
  {
    season: "2026-Q3",
    awards: [
      award("champion", "ana", { rank: 1, points: 6, matches: 2 }),
      award("most_matches", "ana", { matches: 2 }),
    ],
  },
  { season: "2026-Q4", awards: [award("champion", "bea", { rank: 1, points: 3, matches: 2 })] },
];
const seasons = (seasonsEnabled = true) => ({
  groupId: "g",
  timezone: "Europe/Madrid",
  seasonsEnabled,
  seasons: [{ id: "2026-Q3" }, { id: "2026-Q4" }],
});
const snapshots = [
  {
    season: "2026-Q3",
    version: 1,
    kind: "closure",
    correctionId: null,
    ruleVersion: 1,
    takenAt: "2026-10-01T00:00:00.000Z",
    standings: tables[0],
    champions: ["ana"],
    podium: [{ playerId: "ana", rank: 1, points: 6 }],
    awards: awards[0].awards,
  },
];
const matches = [{ id: "m1" }, { id: "m2" }];
const seasonReads = (overrides = {}) => ({
  member: async () => group,
  seasons: async () => seasons(),
  snapshots: async () => snapshots,
  standings: async () => tables,
  awards: async () => awards,
  players: async () => players,
  elo: async () => elo,
  matches: async () => matches,
  ...overrides,
});

test("the season screen gets every standings table, Elo rating and award the reads return, unchanged", async () => {
  // Copied first, so a loader that empties or trims the rows in place can't change what is expected.
  const expected = structuredClone({
    group,
    seasons: seasons(),
    tables,
    snapshots,
    awards,
    players,
    ratings: elo.ratings,
    matches,
  });
  assert.deepEqual(await readGroupSeason(seasonReads()), expected);
});

test("the season screen reads the snapshots only after the seasons, which close any ended season", async () => {
  const order = [];
  let release;
  const seasonsDone = new Promise((resolve) => (release = resolve));
  const result = readGroupSeason(
    seasonReads({
      seasons: () => seasonsDone.then(() => (order.push("seasons"), seasons())),
      snapshots: async () => (order.push("snapshots"), snapshots),
    }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, []);
  release();
  assert.deepEqual((await result).snapshots, snapshots);
  assert.deepEqual(order, ["seasons", "snapshots"]);
});

test("with seasons turned off the season screen gets the notice data only", async () => {
  let snapshotsRead = false;
  const data = await readGroupSeason(
    seasonReads({
      seasons: async () => seasons(false),
      snapshots: async () => ((snapshotsRead = true), snapshots),
    }),
  );
  assert.deepEqual(data, {
    group,
    seasons: seasons(false),
    tables: [],
    snapshots: [],
    awards: [],
    players: [],
    ratings: [],
    matches: [],
  });
  assert.equal(snapshotsRead, false);
});

test("a non-member's season screen is missing even when the other reads fail first", async () => {
  let release;
  const member = new Promise((resolve) => (release = resolve));
  const denied = async () => {
    throw new Error("permission denied");
  };
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const result = readGroupSeason({
      member: () => member,
      seasons: denied,
      snapshots: denied,
      standings: denied,
      awards: denied,
      players: denied,
      elo: denied,
      matches: denied,
    });
    await new Promise((resolve) => setImmediate(resolve));
    release(null);
    assert.equal(await result, null);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

for (const read of ["standings", "awards", "elo"]) {
  test(`a failed ${read} read fails the season load instead of showing an empty season`, async () => {
    await assert.rejects(
      readGroupSeason(seasonReads({ [read]: async () => Promise.reject(new Error("offline")) })),
      /offline/,
    );
  });
}

test("the Stats screen shows a non-member «missing», not «failed», though its other reads fail first (MAR-613)", async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  const denied = async () => {
    throw new Error("permission denied");
  };
  try {
    const result = await readGroupStats({
      member: () => new Promise((resolve) => setImmediate(() => resolve(null))),
      seasons: denied,
      standings: denied,
      players: denied,
      matches: denied,
      events: denied,
      votes: denied,
    });
    assert.equal(result, null);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});
