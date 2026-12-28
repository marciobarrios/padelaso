import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationPath } from "../src/notifications/destination.ts";

const groupId = "12345678-1234-1234-1234-123456789abc";
const subjectId = "87654321-4321-4321-4321-cba987654321";

test("a notification opens the screen it's about, and nothing else its data says", () => {
  for (const [data, path] of [
    [{ kind: "match_recorded", groupId, subjectId }, `/matches/${subjectId}`],
    [{ kind: "voting_open", groupId, subjectId }, `/matches/${subjectId}`],
    [{ kind: "scheduled_match_signup", groupId, subjectId }, `/scheduled/${subjectId}`],
    [{ kind: "scheduled_match_full", groupId, subjectId }, `/scheduled/${subjectId}`],
    [{ kind: "scheduled_match_reminder", groupId, subjectId }, `/scheduled/${subjectId}`],
    [{ kind: "season_closed", groupId, subjectId, season: "2026-Q4" }, `/groups/${groupId}?temporada=2026-Q4`],
    [{ kind: "season_closed", groupId, subjectId, season: "2026-Q4&x=1" }, `/groups/${groupId}`],
    // A kind added after this build.
    [{ kind: "group_renamed", groupId, subjectId }, `/groups/${groupId}`],
    [{ kind: "match_recorded", groupId, subjectId: "../settings" }, null],
    [{ kind: "scheduled_match_full", groupId }, null],
    [{ kind: "season_closed", groupId: `${groupId}/invite` }, null],
    [{ groupId, subjectId }, null],
    [undefined, null],
  ])
    assert.equal(notificationPath(data), path, JSON.stringify(data));
});
