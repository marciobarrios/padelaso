import assert from "node:assert/strict";
import { test } from "node:test";
import { ScoreSync } from "../src/live/score-sync.ts";

/** A queue's state and listeners, and how many times the scorer read the match again. */
function scorer({ events = [], pending = 0 } = {}) {
  const listeners = new Set();
  const s = {
    state: { snapshot: { events }, pending: Array.from({ length: pending }, (_, i) => ({ commandId: `tap-${i}` })) },
    reads: 0,
    setPending(count) {
      s.state = { ...s.state, pending: Array.from({ length: count }, (_, i) => ({ commandId: `tap-${i}` })) };
      for (const listener of listeners) listener();
    },
  };
  s.sync = new ScoreSync({
    getState: () => s.state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reload: () => {
      s.reads += 1;
    },
  });
  return s;
}

test("a deleted event reads the score again only when it is one shown here", () => {
  const s = scorer({ events: [{ id: "event-1" }] });
  // Deletes can't be filtered by match, so other matches' deletes arrive too.
  s.sync.changed({ table: "match_events", type: "DELETE", eventId: "event-of-another-match" });
  s.sync.changed({ table: "match_events", type: "DELETE", eventId: null });
  assert.equal(s.reads, 0);
  s.sync.changed({ table: "match_events", type: "DELETE", eventId: "event-1" });
  assert.equal(s.reads, 1);
});

test("a highlight added and removed elsewhere before the read that shows it returns is read again", () => {
  const s = scorer();
  s.sync.changed({ table: "match_events", type: "INSERT", eventId: "event-2" });
  // The read started by the insert can still return with the highlight on it.
  s.sync.changed({ table: "match_events", type: "DELETE", eventId: "event-2" });
  assert.equal(s.reads, 2);
});

test("while taps are being sent, the read waits until they are answered, then happens once", () => {
  const s = scorer({ pending: 2 });
  s.sync.changed({ table: "matches" });
  s.sync.connected();
  assert.equal(s.reads, 0, "a snapshot that already counts a pending tap would show it twice");
  s.setPending(1);
  assert.equal(s.reads, 0);
  s.setPending(0);
  assert.equal(s.reads, 1);
  s.setPending(0);
  assert.equal(s.reads, 1, "a missed change is read once");
});
