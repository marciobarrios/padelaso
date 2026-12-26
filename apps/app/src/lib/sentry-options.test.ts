import { afterEach, describe, expect, it, vi } from "vitest";
import { createBeforeSend } from "./sentry-options";

afterEach(() => vi.useRealTimers());

describe("Sentry error storm guard", () => {
  it("suppresses repeated failures until the next minute", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01"));
    const beforeSend = createBeforeSend();
    const event = {
      type: undefined,
      exception: { values: [{ type: "Error", value: "Realtime failed" }] },
    };
    expect(beforeSend(event)).toBe(event);
    expect(beforeSend({ ...event, event_id: "another-occurrence" })).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(beforeSend(event)).toBe(event);
  });

  it("caps distinct errors as well as duplicates, then recovers", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01"));
    const beforeSend = createBeforeSend();
    for (let i = 0; i < 20; i += 1) {
      expect(beforeSend({ type: undefined, message: `Failure ${i}` })).not.toBeNull();
    }
    expect(beforeSend({ type: undefined, message: "Another failure" })).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(beforeSend({ type: undefined, message: "Another failure" })).not.toBeNull();
  });
});

// MAR-812: the browser SDK describes a plain object by its keys and marks it synthetic, and Sentry
// titles a synthetic error with the function that reported it, ignoring its message.
describe("database error titles", () => {
  const browserEvent = () => ({
    type: undefined,
    exception: { values: [{ type: "Error", value: "Object captured as exception with keys: code, details, hint, message", mechanism: { type: "generic", handled: true, synthetic: true } }] },
  });

  it("titles each failed request with its message and code, and doesn't drop a second one as a repeat", () => {
    const beforeSend = createBeforeSend();
    const send = (error: { code?: string; message: string }) => beforeSend(browserEvent(), { originalException: error });

    const deadlock = send({ code: "40P01", message: "deadlock detected" });
    expect(deadlock?.exception?.values?.[0].value).toBe("deadlock detected (40P01)");
    expect(deadlock?.exception?.values?.[0].mechanism).toMatchObject({ handled: true, synthetic: false });
    expect(deadlock?.fingerprint).toEqual(["{{ default }}", "40P01"]);
    // Only the message: an answer from the gateway, not the database.
    expect(send({ message: "upstream timed out" })?.exception?.values?.[0].value).toBe("upstream timed out");
    expect(send({ code: "40P01", message: "deadlock detected" })).toBeNull();
  });
});
