import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PENDING, ScoreQueue, TAP_LIFETIME_MS, parseStoredQueue, pendingPoints } from "../src/live/score-queue.ts";

const user = "11111111-1111-4111-8111-111111111111";
const match = "2d0d3d15-49ab-4885-863f-a4affb0edf1f";
const group = "915f6aab-cfa3-46de-ab40-ff198ec2df67";
const target = Object.freeze({ userId: user, matchId: match, groupId: group });
const flush = () => new Promise((resolve) => setImmediate(resolve));

/**
 * A server with the native v1 rules the queue relies on: receipts replay by
 * command ID, and a command must name the current revision and session.
 */
function server() {
  const s = { revision: 4, session: "session-1", sets: [{ id: "set-1", team1Score: 2, team2Score: 1 }], events: [], receipts: new Map() };
  s.snapshot = () => ({
    version: 1, matchId: match, sessionId: s.session, groupId: group, revision: s.revision,
    generatedAt: new Date(0).toISOString(), authorizationExpiresAt: null, date: new Date(0).toISOString(),
    courtNumber: null, roster: [], team1: [], team2: [],
    sets: s.sets.map((set) => ({ ...set })), activeSetId: s.sets.at(-1)?.id ?? null, events: s.events.map((event) => ({ ...event })),
  });
  s.error = (command, code) => ({ ok: false, error: { version: 1, commandId: command.commandId, occurredAt: new Date(0).toISOString(), code, message: code, retryAfterMs: null, canonicalRevision: s.revision } });
  s.apply = (command) => {
    const receipt = s.receipts.get(command.commandId);
    if (receipt) {
      assert.deepEqual(command, receipt.command, "a retry must be the identical command");
      return { ok: true, data: { ...receipt.ack, status: "replayed", snapshot: s.snapshot() } };
    }
    if (command.sessionId !== s.session) return s.error(command, "STALE_SESSION");
    if (command.expectedRevision !== s.revision) return s.error(command, "STALE_REVISION");
    const set = s.sets.find((item) => item.id === command.setId);
    if (command.kind === "event.create") s.events.push({ id: command.eventId, playerId: command.playerId, type: command.type, sequence: s.events.length + 1, createdAt: new Date(0).toISOString() });
    if (command.kind === "event.undo") {
      if (!s.events.some((event) => event.id === command.eventId)) return s.error(command, "NOT_FOUND");
      s.events = s.events.filter((event) => event.id !== command.eventId);
    }
    if (command.kind === "score.delta") set[`team${command.team}Score`] = Math.max(0, set[`team${command.team}Score`] + command.delta);
    s.revision += 1;
    const ack = { version: 1, matchId: match, sessionId: s.session, commandId: command.commandId, status: "applied", appliedRevision: s.revision, acknowledgedAt: new Date(0).toISOString(), snapshot: s.snapshot() };
    s.receipts.set(command.commandId, { command, ack });
    return { ok: true, data: ack };
  };
  return s;
}

/** The phone's storage, kept across "restarts" (new queues on the same disk). */
const disk = () => new Map();

let ids = 0;
async function queue(send, { userId = async () => user, owner = user, storage = disk(), clientId = "phone", now = () => 1_000_000, save } = {}) {
  let sequence = 0;
  const sent = [];
  const tokens = [];
  const q = new ScoreQueue(match, {
    userId: owner,
    load: async () => storage.get(owner) ?? null,
    save: async (raw) => {
      if (save) await save(raw);
      if (raw === null) storage.delete(owner);
      else storage.set(owner, raw);
    },
    send: async (command, accessToken) => {
      sent.push(command);
      tokens.push(accessToken);
      return send(command);
    },
    currentUser: async () => {
      const id = await userId();
      return id ? { id, accessToken: `token-${id}` } : id;
    },
    now,
    uuid: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`,
    // Timers never fire on their own: a send answers first unless it hangs.
    wait: () => new Promise(() => {}),
    clientId,
    nextSequence: () => ++sequence,
  });
  await q.ready;
  return { q, sent, storage, tokens };
}

const point = (team, delta = 1) => ({ kind: "score.delta", setId: "set-1", team, delta });
const highlight = (eventId) => ({ kind: "event.create", eventId, playerId: "player-1", type: "ace" });
let commands = 0;
const highlightCommand = (eventId) => ({ ...highlight(eventId), commandId: `seed-${++commands}`, sessionId: "session-1", matchId: match });

test("rapid taps are sent one at a time, in order, each against the revision its predecessor left", async () => {
  const s = server();
  const { q, sent } = await queue(async (command) => s.apply(command));
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  q.tap(target, point(1));
  q.tap(target, point(2));
  assert.deepEqual(pendingPoints(q.getState()), { team1: 2, team2: 1 }, "pending taps are counted apart from the saved score");
  for (let i = 0; i < 5; i++) await flush();
  assert.deepEqual(sent.map((c) => [c.expectedRevision, c.sequence, c.team]), [[4, 1, 1], [5, 2, 1], [6, 3, 2]]);
  assert.equal(new Set(sent.map((c) => c.commandId)).size, 3, "one command ID per tap");
  assert.deepEqual(q.getState().snapshot.sets, [{ id: "set-1", team1Score: 4, team2Score: 2 }]);
  assert.equal(q.getState().pending.length, 0);
});

test("a tap whose answer never came is retried as the identical command and counted once", async () => {
  const s = server();
  let dropFirst = true;
  const { q, sent } = await queue(async (command) => {
    const result = s.apply(command); // committed on the server…
    if (dropFirst) {
      dropFirst = false;
      // …another device scores meanwhile…
      s.sets[0].team2Score += 1;
      s.revision += 1;
      throw new Error("network lost"); // …and the phone never heard back.
    }
    return result;
  });
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(q.getState().retrying, true);
  assert.equal(q.getState().pending.length, 1, "an unknown outcome is not shown as saved");
  q.resume();
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0]);
  assert.equal(s.sets[0].team1Score, 3, "the point counts once");
  assert.equal(q.getState().pending.length, 0);
  assert.deepEqual(q.getState().snapshot.sets[0], { id: "set-1", team1Score: 3, team2Score: 2 }, "the replay shows the newer score");
  // The next tap is made after seeing that score, so it goes against it.
  q.tap(target, point(2));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(q.getState().problem, null);
  assert.equal(s.sets[0].team2Score, 3);
});

test("a highlight whose answer never came is resent unchanged and saved once", async () => {
  const s = server();
  let dropFirst = true;
  const { q, sent } = await queue(async (command) => {
    const result = s.apply(command);
    if (dropFirst) {
      dropFirst = false;
      throw new Error("network lost");
    }
    return result;
  });
  q.applySnapshot(s.snapshot());
  q.tap(target, highlight("event-1"));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(q.getState().pending.length, 1, "an unknown outcome is not shown as saved");
  q.resume();
  for (let i = 0; i < 3; i++) await flush();
  assert.deepEqual(sent[1], sent[0]);
  assert.deepEqual(s.events.map((event) => event.id), ["event-1"]);
  assert.deepEqual(q.getState().snapshot.events.map((event) => event.id), ["event-1"]);
  assert.equal(q.getState().pending.length, 0);
});

test("undo removes only the saved event picked, once", async () => {
  const s = server();
  s.apply({ ...highlightCommand("event-1"), expectedRevision: 4 });
  s.apply({ ...highlightCommand("event-2"), expectedRevision: 5 });
  const { q, sent } = await queue(async (command) => s.apply(command));
  q.applySnapshot(s.snapshot());
  assert.equal(q.tap(target, { kind: "event.undo", eventId: "event-9" }), false, "an event that isn't saved can't be undone");
  assert.equal(q.tap(target, { kind: "event.undo", eventId: "event-1" }), true);
  assert.equal(q.tap(target, { kind: "event.undo", eventId: "event-1" }), false, "a second tap doesn't undo it again");
  for (let i = 0; i < 3; i++) await flush();
  assert.deepEqual(sent.map((c) => [c.kind, c.eventId]), [["event.undo", "event-1"]]);
  assert.deepEqual(s.events.map((event) => event.id), ["event-2"]);
  assert.equal(q.getState().problem, null);
});

test("a change made on another device stops the queue instead of rebasing the taps after it", async () => {
  const s = server();
  const { q, sent } = await queue(async (command) => {
    const result = s.apply(command);
    // Another device scores right after this phone's first tap.
    if (sent.length === 1) {
      s.sets[0].team2Score += 1;
      s.revision += 1;
    }
    return result;
  });
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  q.tap(target, point(1));
  q.tap(target, point(1));
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(sent.length, 2, "the third tap is never sent");
  assert.equal(q.getState().problem, "stale");
  assert.equal(q.getState().pending.length, 0);
  assert.deepEqual(s.sets[0], { id: "set-1", team1Score: 3, team2Score: 2 });
  assert.equal(q.tap(target, point(1)), false, "taps wait until the user has seen the new score");
});

test("an expired sign-in keeps the taps and sends them unchanged once resumed", async () => {
  const s = server();
  let signedIn = false;
  const { q, sent } = await queue(async (command) => (signedIn ? s.apply(command) : s.error(command, "AUTH_EXPIRED")));
  q.applySnapshot(s.snapshot());
  q.tap(target, point(2));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(q.getState().problem, "auth");
  assert.equal(q.getState().pending.length, 1);
  signedIn = true;
  q.resume();
  for (let i = 0; i < 3; i++) await flush();
  assert.deepEqual(sent[1], sent[0]);
  assert.equal(s.sets[0].team2Score, 2);
});

test("taps made by an account that is no longer signed in are dropped, not sent", async () => {
  const s = server();
  const { q, sent } = await queue(async (command) => s.apply(command), { userId: async () => "22222222-2222-4222-8222-222222222222" });
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(sent.length, 0);
  assert.equal(q.getState().problem, "signedOut");
  assert.equal(q.getState().pending.length, 0);
});

test("a sign-in that can't be checked (offline refresh) keeps the tap instead of dropping it", async () => {
  const s = server();
  let offline = true;
  const { q, sent } = await queue(async (command) => s.apply(command), { userId: async () => (offline ? undefined : user) });
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(sent.length, 0);
  assert.equal(q.getState().problem, null);
  assert.equal(q.getState().pending.length, 1);
  offline = false;
  q.resume();
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(sent.length, 1);
  assert.equal(s.sets[0].team1Score, 3);
});

test("closing the app mid-send and reopening it retries the identical command, counted once, then the taps after it", async () => {
  const s = server();
  const storage = disk();
  // The first launch: the first tap commits but the app is closed before the answer arrives.
  const first = await queue(async (command) => {
    s.apply(command);
    return new Promise(() => {});
  }, { storage, clientId: "launch-1" });
  first.q.applySnapshot(s.snapshot());
  first.q.tap(target, point(1));
  first.q.tap(target, point(2));
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(first.sent.length, 1);
  assert.equal(s.sets[0].team1Score, 3);

  // The next launch has a new client ID and no snapshot yet: the stored command goes first, unchanged.
  const second = await queue(async (command) => s.apply(command), { storage, clientId: "launch-2" });
  for (let i = 0; i < 5; i++) await flush();
  assert.deepEqual(second.sent[0], first.sent[0], "the stored command is sent again byte for byte");
  assert.equal(second.sent[1].expectedRevision, 5, "the next tap goes against the revision the first one left");
  assert.deepEqual(s.sets[0], { id: "set-1", team1Score: 3, team2Score: 2 }, "each tap counts once");
  assert.equal(second.q.getState().pending.length, 0);
  assert.equal(storage.size, 0, "nothing is left to send");
});

test("a tap whose answer arrived is not sent again after a restart", async () => {
  const s = server();
  const { q, storage } = await queue(async (command) => s.apply(command));
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  for (let i = 0; i < 5; i++) await flush();
  const next = await queue(async (command) => s.apply(command), { storage });
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(next.sent.length, 0);
  assert.equal(s.sets[0].team1Score, 3);
});

test("a stored queue is read only for the account and match it names", () => {
  const other = "22222222-2222-4222-8222-222222222222";
  const tap = { commandId: "c-1", target, sessionId: "session-1", intent: point(1), createdAt: new Date(0).toISOString(), expiresAt: new Date(TAP_LIFETIME_MS).toISOString() };
  const stored = { version: 1, userId: user, matchId: match, base: 4, pending: [tap], sent: [], problem: null };
  const raw = (value) => JSON.stringify(value);
  assert.ok(parseStoredQueue(raw(stored), user, match));
  for (const [name, text, userId, matchId] of [
    ["another account", raw(stored), other, match],
    ["another match", raw(stored), user, "915f6aab-cfa3-46de-ab40-ff198ec2df67"],
    ["a tap made by another account", raw({ ...stored, pending: [{ ...tap, target: { ...target, userId: other } }] }), user, match],
    ["a tap for another match", raw({ ...stored, pending: [{ ...tap, target: { ...target, matchId: other } }] }), user, match],
    ["a sent command for no stored tap", raw({ ...stored, sent: [{ commandId: "c-2", matchId: match }] }), user, match],
    ["more taps than the limit", raw({ ...stored, pending: Array.from({ length: MAX_PENDING + 1 }, (_, i) => ({ ...tap, commandId: `c-${i}` })) }), user, match],
    ["not JSON", "{", user, match],
  ])
    assert.equal(parseStoredQueue(text, userId, matchId), null, name);
});

test("a command is sent only once it is stored, and with the token of the account that was checked", async () => {
  const s = server();
  let failing = true;
  let checks = 0;
  const { q, sent, tokens } = await queue(async (command) => s.apply(command), {
    save: async () => {
      if (failing) throw new Error("disk full");
    },
    // The session changes right after each check.
    userId: async () => (checks++ % 2 === 0 ? user : "22222222-2222-4222-8222-222222222222"),
  });
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(sent.length, 0, "a command that a restart couldn't resend identically is not sent");
  assert.equal(q.getState().retrying, true);
  failing = false;
  checks = 0;
  q.resume();
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(tokens, [`token-${user}`]);
  assert.equal(s.sets[0].team1Score, 3);
});

test("stored taps older than their lifetime are dropped, and the next open says so", async () => {
  const s = server();
  const storage = disk();
  const first = await queue(async () => new Promise(() => {}), { storage });
  first.q.applySnapshot(s.snapshot());
  first.q.tap(target, point(1));
  for (let i = 0; i < 3; i++) await flush();
  const later = await queue(async (command) => s.apply(command), { storage, now: () => 1_000_000 + TAP_LIFETIME_MS });
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(later.sent.length, 0);
  assert.equal(later.q.getState().problem, "expired");
  const reopened = await queue(async (command) => s.apply(command), { storage });
  assert.equal(reopened.q.getState().problem, "expired", "the reason outlives a restart until seen");
  reopened.q.resume();
  await flush();
  assert.equal(storage.size, 0);
});

test("signing out drops the taps, stops sending, and tells the account when it opens the scorer again", async () => {
  const s = server();
  let answer;
  const { q, sent, storage } = await queue(async () => new Promise((resolve) => (answer = resolve)));
  q.applySnapshot(s.snapshot());
  q.tap(target, point(1));
  q.tap(target, point(1));
  for (let i = 0; i < 3; i++) await flush();
  q.signOut();
  answer({ ok: false, error: { code: "INTERNAL_ERROR", retryAfterMs: 0 } });
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(sent.length, 1, "the second tap is never sent");
  assert.equal(q.getState().problem, "signedOut");
  assert.equal(q.tap(target, point(1)), false);
  const reopened = await queue(async (command) => s.apply(command), { storage });
  for (let i = 0; i < 3; i++) await flush();
  assert.equal(reopened.sent.length, 0);
  assert.equal(reopened.q.getState().problem, "signedOut");
});

test("the queue holds at most MAX_PENDING taps", async () => {
  const s = server();
  const { q } = await queue(async () => new Promise(() => {}));
  q.applySnapshot(s.snapshot());
  for (let i = 0; i < MAX_PENDING; i++) assert.equal(q.tap(target, point(1)), true);
  assert.equal(q.tap(target, point(1)), false);
  assert.equal(q.getState().pending.length, MAX_PENDING);
});
