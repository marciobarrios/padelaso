import assert from "node:assert/strict";
import { test } from "node:test";
import { readGroupElo, settleGroupLoad } from "../src/competition/group-load.ts";

const group = { id: "g", name: "Martes", emoji: "🎾" };
const elo = { groupId: "g", ratings: [], events: [] };
const reads = (overrides = {}) => ({
  member: async () => group,
  seasons: async () => ({ groupId: "g", seasonsEnabled: true, timezone: "Europe/Madrid", seasons: [] }),
  players: async () => [],
  elo: async () => elo,
  ...overrides,
});

test("the Elo screens read membership, seasons, players and the rating history", async () => {
  const data = await readGroupElo(reads());
  assert.deepEqual(data, { group, seasons: { seasonsEnabled: true, timezone: "Europe/Madrid" }, players: [], elo });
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
        seasons: async () => {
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
