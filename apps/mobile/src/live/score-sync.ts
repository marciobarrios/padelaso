// Pure, so node tests can run it (tests/score-sync.test.mjs). No React, no Supabase.
import type { ScoreQueueState } from "./score-queue";

/*
 * Keeps the phone scorer in step with changes made elsewhere (MAR-572): the
 * web, another phone or the Watch. The realtime channel only says that the
 * match changed; the scorer then reads the canonical snapshot again, and the
 * queue shows it unless it's older than the one shown.
 *
 * While this phone has taps being sent, a read waits until they're answered:
 * a snapshot that already counts a tap still shown as pending would count it
 * twice. A change made elsewhere meanwhile also stops those taps as stale,
 * which reads the score again anyway.
 */

/** A row change the realtime channel reported for the live match. */
export type ScoreChange =
  | { table: "matches" }
  | { table: "match_events"; type: "INSERT" | "UPDATE" | "DELETE"; eventId: string | null };

export type ScoreSyncDeps = {
  getState: () => ScoreQueueState;
  subscribe: (listener: () => void) => () => void;
  reload: () => void;
};

export class ScoreSync {
  private missed = false;
  /** Events this match gained since the scorer opened, which a read may not show yet. */
  private readonly added = new Set<string>();
  private readonly deps: ScoreSyncDeps;
  private readonly unsubscribe: () => void;

  constructor(deps: ScoreSyncDeps) {
    this.deps = deps;
    this.unsubscribe = deps.subscribe(() => this.drained());
  }

  /** A change to the match or its highlights. */
  changed(change: ScoreChange) {
    if (change.table === "match_events") {
      const { type, eventId } = change;
      if (type === "INSERT" && eventId) this.added.add(eventId);
      // A delete carries only the event's ID and can't be filtered by match:
      // only an event of this match changes this score, whether it's shown or
      // was added while the read that would show it is still on its way.
      if (type === "DELETE") {
        const shown = this.deps.getState().snapshot?.events ?? [];
        const ours = eventId !== null && (this.added.delete(eventId) || shown.some((event) => event.id === eventId));
        if (!ours) return;
      }
    }
    this.read();
  }

  /** The channel joined or joined again (after a dropped connection): anything may have changed meanwhile. */
  connected() {
    this.read();
  }

  dispose() {
    this.unsubscribe();
  }

  private read() {
    if (this.deps.getState().pending.length > 0) {
      this.missed = true;
      return;
    }
    this.deps.reload();
  }

  private drained() {
    if (!this.missed || this.deps.getState().pending.length > 0) return;
    this.missed = false;
    this.deps.reload();
  }
}
