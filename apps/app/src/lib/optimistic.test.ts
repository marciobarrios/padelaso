import { describe, expect, it, vi } from "vitest";
import { mutate, unstable_serialize } from "swr";
import { cache } from "swr/_internal";

const captureException = vi.fn();
vi.mock("@sentry/nextjs", () => ({ captureException }));

const { change, onWriteFailure, optimistic, settled } = await import("./optimistic");

const read = (key: readonly unknown[]) => cache.get(unstable_serialize(key))?.data;

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("optimistic", () => {
  it("runs writes in the order they were made, so an event never reaches the database before its match", async () => {
    const order: string[] = [];
    const match = deferred();
    void optimistic({ changes: [], write: () => match.promise.then(() => void order.push("match")) });
    const event = optimistic({ changes: [], write: async () => void order.push("event") });
    await Promise.resolve();
    expect(order).toEqual([]);
    match.resolve();
    await event;
    expect(order).toEqual(["match", "event"]);
  });

  it("shows the change at once and puts the old value back when the write fails", async () => {
    const key = ["list", "rollback"] as const;
    await mutate(key, ["a"], { revalidate: false });
    const failed = vi.fn();
    const unsubscribe = onWriteFailure(failed);
    const write = deferred();

    const result = optimistic({
      changes: [change<string[]>(key, (list) => [...(list ?? []), "b"])],
      write: () => write.promise,
    });
    await Promise.resolve();
    expect(read(key)).toEqual(["a", "b"]);

    write.reject(new Error("offline"));
    expect(await result).toBe(false);
    expect(read(key)).toEqual(["a"]);
    expect(failed).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it("lets reads wait for the writes in flight", async () => {
    const write = deferred();
    void optimistic({ changes: [], write: () => write.promise });
    let done = false;
    const reading = settled().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    write.resolve();
    await reading;
    expect(done).toBe(true);
  });
});
