"use client";

import { mutate, type Middleware } from "swr";
import * as Sentry from "@sentry/nextjs";

/**
 * Optimistic writes: the screen changes at once, the write runs in the
 * background, and a failed write puts every changed cache entry back and
 * raises the «couldn't save» notice.
 *
 * Writes run one after another, in the order they were made, so a write that
 * depends on an earlier one (an event on a match just created) never reaches
 * the database first. Reads wait for the writes in flight (see
 * `waitForWrites`), so a refetch can't replace the optimistic data with a
 * state from before the write.
 */

type Key = readonly unknown[];
interface Change<T = unknown> {
  key: Key;
  update: (current: T | undefined) => T | undefined;
}

let tail: Promise<unknown> = Promise.resolve();
/** What the notice says: the general «couldn't save», or the reason when trying again can't work. */
export type FailureNotice = "saveFailed" | "alreadyRecorded";
const failureListeners = new Set<(notice: FailureNotice) => void>();

/** Resolves once every write made so far has finished, whether it worked or not. */
export function settled(): Promise<void> {
  return tail.then(
    () => undefined,
    () => undefined,
  );
}

/** One entry in `optimistic`'s list: how to change a cached value now. */
export function change<T>(key: Key, update: (current: T | undefined) => T | undefined): Change {
  return { key, update: update as Change["update"] };
}

/**
 * Applies `changes` to the cache now, then runs `write` after the writes
 * before it. On success the changed keys (and `revalidate`) are read again
 * for the server's state; on failure the old values come back, `onError`
 * runs and the notice shows, with the text `onError` picks if it returns one. Resolves to whether the write worked; it never
 * rejects, so callers can fire and forget.
 */
export function optimistic({
  changes,
  write,
  revalidate = [],
  onError,
}: {
  changes: Change[];
  write: () => Promise<unknown>;
  revalidate?: Key[];
  onError?: (error: unknown) => FailureNotice | void;
}): Promise<boolean> {
  const previous = new Map<Key, unknown>();
  for (const { key, update } of changes) {
    void mutate(
      key,
      (current: unknown) => {
        if (!previous.has(key)) previous.set(key, current);
        return update(current);
      },
      { revalidate: false },
    );
  }
  const run = tail.then(write, write);
  tail = run.catch(() => undefined);
  return run.then(
    () => {
      for (const key of [...changes.map((c) => c.key), ...revalidate]) void mutate(key);
      return true;
    },
    (error: unknown) => {
      for (const [key, value] of previous) void mutate(key, value, { revalidate: true });
      for (const key of revalidate) void mutate(key);
      Sentry.captureException(error, { tags: { operation: "optimistic-write" } });
      const notice = onError?.(error) || "saveFailed";
      for (const listener of failureListeners) listener(notice);
      return false;
    },
  );
}

/** Called when an optimistic write fails; returns the unsubscribe. */
export function onWriteFailure(listener: (notice: FailureNotice) => void) {
  failureListeners.add(listener);
  return () => void failureListeners.delete(listener);
}

/** SWR middleware: every read waits for the writes in flight before it fetches. */
export const waitForWrites: Middleware = (useSWRNext) => (key, fetcher, config) =>
  useSWRNext(
    key,
    fetcher && ((...args: unknown[]) => settled().then(() => fetcher(...args))),
    config,
  );
