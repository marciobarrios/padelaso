import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationPath } from "../src/notifications/destination.ts";
import { isOffline } from "../src/notifications/offline.ts";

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
    [{ kind: "season_closed", groupId, subjectId }, `/groups/${groupId}`],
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

test("a phone that couldn't register is offline only when a request got no answer (MAR-831)", () => {
  const google = "Fetching the token failed: java.util.concurrent.ExecutionException: java.io.IOException:";
  for (const [error, offline] of [
    [{ code: "ERR_NOTIFICATIONS_NETWORK_ERROR", message: "Error encountered while fetching Expo token" }, true],
    [{ code: "", message: "TypeError: Network request failed" }, true],
    [{ code: "E_REGISTRATION_FAILED", message: `${google} SERVICE_NOT_AVAILABLE` }, true],
    [{ code: "E_UNREGISTER_FOR_NOTIFICATIONS_FAILED", message: `${google} TIMEOUT` }, true],
    // A build without the Firebase file, or with the wrong one.
    [{ code: "E_REGISTRATION_FAILED", message: "Unable to get Firebase Messaging instance." }, false],
    [{ code: "E_REGISTRATION_FAILED", message: `${google} FIS_AUTH_ERROR` }, false],
    [{ code: "ERR_NOTIFICATIONS_SERVER_ERROR", message: "expected an OK response, received: 400" }, false],
    [{ code: "42501", message: "permission denied for function register_notification_device" }, false],
    // A server that answered without JSON: supabase-js gives no code at all.
    [{ message: "Bad Gateway" }, false],
    [null, false],
  ])
    assert.equal(isOffline(error), offline, JSON.stringify(error));
});
