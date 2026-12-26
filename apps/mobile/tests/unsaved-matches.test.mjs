import assert from "node:assert/strict";
import { test } from "node:test";
import { discardFailedSave, failedSave, recoverableSave, saveMatch } from "../src/matches/unsaved-matches.ts";
import { settled } from "../src/writes/background.ts";

const user = "user-1";
const record = async (key, save) => {
  const draft = { chosen: ["a", "b", "c", "d"], sets: [{ team1: "6", team2: "4" }] };
  saveMatch({ match: { id: key, groupId: "group-1", createdBy: user }, players: new Map(), request: { idempotencyKey: key }, draft }, save, () => {});
  await settled();
  await new Promise((resolve) => setImmediate(resolve));
  return draft;
};

// MAR-809: only the match's own screen could bring the form back, so leaving it lost the match.
test("a match whose save failed stays recoverable for who entered it until it's discarded", async () => {
  const draft = await record("offline", () => Promise.reject(new Error("offline")));
  assert.equal(recoverableSave(user)?.key, "offline");
  assert.equal(recoverableSave("user-2"), undefined);
  assert.deepEqual(failedSave("offline"), { draft, request: { idempotencyKey: "offline" }, code: null });
  discardFailedSave("offline");
  assert.equal(recoverableSave(user), undefined);
});

test("a refused match is recoverable, unless someone else already recorded the result", async () => {
  await record("busy", async () => ({ status: "rejected", code: "BUSY" }));
  await record("recorded", async () => ({ status: "rejected", code: "ALREADY_RECORDED" }));
  assert.equal(recoverableSave(user)?.key, "busy");
  discardFailedSave("busy");
  assert.equal(recoverableSave(user), undefined);
});
