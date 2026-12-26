// Pure, so node tests can run it (tests/background-writes.test.mjs). No React, no Supabase.

/*
 * Optimistic writes on the phone, as on the web (apps/app/src/lib/optimistic):
 * a screen shows the change at once and hands the write to `inBackground`.
 * Writes run one after another in the order they were made, so a write that
 * names a version or an event never overtakes the one that produced it, and
 * reads that call `settled` first never show a state from before a write.
 * A screen whose write fails puts its change back and calls
 * `reportWriteFailure`, which raises the «couldn't save» notice.
 */

let tail: Promise<unknown> = Promise.resolve();
/** What the notice says: the general «couldn't save», or the reason when trying again can't work. */
export type FailureNotice = "saveFailed" | "alreadyRecorded";
const failureListeners = new Set<(notice: FailureNotice) => void>();

/** Runs `write` after every write handed over before it, whether those worked or not. */
export function inBackground<T>(write: () => Promise<T>): Promise<T> {
  const run = tail.then(write, write);
  tail = run.catch(() => undefined);
  return run;
}

/** Resolves once every write handed over so far has finished. */
export function settled(): Promise<void> {
  return tail.then(
    () => undefined,
    () => undefined,
  );
}

export function reportWriteFailure(notice: FailureNotice = "saveFailed") {
  for (const listener of failureListeners) listener(notice);
}

/** Called when a background write fails; returns the unsubscribe. */
export function onWriteFailure(listener: (notice: FailureNotice) => void) {
  failureListeners.add(listener);
  return () => void failureListeners.delete(listener);
}
