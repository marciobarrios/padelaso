import assert from "node:assert/strict";
import { test } from "node:test";
import { inBackground, settled } from "../src/writes/background.ts";

// A remove names the version the add before it returns, so it must never run first.
test("background writes run in the order they were handed over, even after one fails", async () => {
  const order = [];
  let finishAdd;
  const add = inBackground(() => new Promise((resolve) => (finishAdd = resolve)).then(() => order.push("add")));
  const failed = inBackground(async () => {
    order.push("vote");
    throw new Error("offline");
  });
  const remove = inBackground(async () => order.push("remove"));
  await Promise.resolve();
  assert.deepEqual(order, []);
  finishAdd();
  await add;
  await assert.rejects(failed);
  await remove;
  assert.deepEqual(order, ["add", "vote", "remove"]);
});

test("settled waits for the writes in flight", async () => {
  let finish;
  void inBackground(() => new Promise((resolve) => (finish = resolve)));
  let done = false;
  const reading = settled().then(() => (done = true));
  await Promise.resolve();
  assert.equal(done, false);
  finish();
  await reading;
  assert.equal(done, true);
});
