import assert from "node:assert/strict";
import { test } from "node:test";
import { isForLiveMatch, parseLiveMatch, scoringTarget, serializeLiveMatch } from "../src/live/live-match-target.ts";

const match = "2d0d3d15-49ab-4885-863f-a4affb0edf1f";
const other = "a965a546-62cb-4d0a-85e5-2e38ce24b5fd";
const group = "915f6aab-cfa3-46de-ab40-ff198ec2df67";

test("a stored live match is read back only when it's a well-formed choice", () => {
  for (const [raw, expected, why] of [
    [serializeLiveMatch({ matchId: match, groupId: group }), { matchId: match, groupId: group }, "what was stored"],
    [null, null, "nothing stored"],
    ["", null, "empty"],
    ["not json", null, "corrupt keychain value"],
    ["null", null, "JSON null"],
    [JSON.stringify(match), null, "a bare match id from another format"],
    [JSON.stringify({ matchId: match }), null, "no group"],
    [JSON.stringify({ matchId: "x", groupId: group }), null, "not a match id"],
    [JSON.stringify({ matchId: match, groupId: 7 }), null, "group not a string"],
  ]) {
    assert.deepEqual(parseLiveMatch(raw), expected, why);
  }
});

test("a command made for a live match stays on it after the user changes the live match", () => {
  const live = { matchId: match, groupId: group };
  const pending = scoringTarget("user-a", live);
  // The user picks another match, in another group, and the old choice object is reused.
  const next = { matchId: other, groupId: "other-group" };
  Object.assign(live, next);
  assert.deepEqual(pending, { userId: "user-a", matchId: match, groupId: group });
  assert.throws(() => {
    pending.matchId = other;
  }, TypeError);
  assert.equal(isForLiveMatch(pending, "user-a", next), false, "now queued for the previous match");
  assert.equal(isForLiveMatch(pending, "user-b", { matchId: match, groupId: group }), false, "another account");
  assert.equal(isForLiveMatch(pending, "user-a", null), false, "live match removed");
  assert.equal(isForLiveMatch(pending, "user-a", { matchId: match, groupId: group }), true);
});
