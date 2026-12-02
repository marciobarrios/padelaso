import assert from "node:assert/strict";
import { test } from "node:test";
import { settleFinishedMatch } from "../src/competition/finished-match.ts";

const match = {
  id: "m",
  groupId: "g",
  team1: ["a", "b"],
  team2: ["c", "d"],
  sets: [{ team1Score: 6, team2Score: 4 }],
  finishedAt: null,
};

test("after finishing, the score shown is the server's final one", async () => {
  const fresh = {
    ...match,
    sets: [
      { team1Score: 6, team2Score: 4 },
      { team1Score: 3, team2Score: 6 },
    ],
    finishedAt: "2026-12-02T18:00:00.000Z",
  };
  const reads = [];
  const result = await settleFinishedMatch(match, "2026-12-02T18:00:00.000Z", async (id) => {
    reads.push(id);
    return fresh;
  });
  assert.deepEqual(reads, ["m"]);
  assert.deepEqual(result, { match: fresh, current: true });
});

test("if the read fails, the match keeps its score, is marked finished and flagged as possibly out of date", async () => {
  const failed = await settleFinishedMatch(match, "2026-12-02T18:00:00.000Z", async () => {
    throw new Error("offline");
  });
  assert.deepEqual(failed, { match: { ...match, finishedAt: "2026-12-02T18:00:00.000Z" }, current: false });
  const gone = await settleFinishedMatch(match, "2026-12-02T18:00:00.000Z", async () => null);
  assert.deepEqual(gone, { match: { ...match, finishedAt: "2026-12-02T18:00:00.000Z" }, current: false });
});
