import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { sendDueNotifications } from "./notifications";

// Expo's answers, as https://docs.expo.dev/push-notifications/sending-notifications/
// describes them. Reporting «refused» sends the notification again, so it must
// only happen when Expo surely didn't take it.

const message = {
  id: "delivery",
  token: "ExponentPushToken[a]",
  locale: "es",
  kind: "match_recorded",
  groupId: "group",
  subjectId: "match",
  content: { group: "Los jueves", result: "win", ratingBefore: 1500.4, ratingAfter: 1511.46 },
};

const expo = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", expo);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expo.mockReset();
});

/** Sends what `claim` hands out, and returns what was reported to the database. */
async function report(claim: { messages?: object[]; receipts?: object[] }) {
  const reported: object[] = [];
  const claims = [{ messages: [], receipts: [], ...claim }];
  const rpc = async (name: string, args: { p_results: object[] }) => {
    if (name === "claim_notifications") return { data: claims.shift() ?? { messages: [], receipts: [] }, error: null };
    reported.push(...args.p_results);
    return { data: null, error: null };
  };
  await sendDueNotifications({ rpc } as unknown as SupabaseClient, "key");
  return reported;
}

const answer = (data: unknown, status = 200) => async () => Response.json({ data }, { status });
const unreachable = (code: string) => async () => {
  throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
};
const error = (code: string) => ({ status: "error", message: "…", details: { error: code } });

test.each<[string, typeof fetch, object]>([
  ["took it", answer({ status: "ok", id: "ticket" }), { outcome: "accepted", ticket: "ticket" }],
  ["says the phone is gone", answer(error("DeviceNotRegistered")), { outcome: "gone" }],
  ["refuses the message", answer(error("InvalidCredentials")), { outcome: "refused" }],
  ["is too busy", answer(null, 429), { outcome: "refused" }],
  ["fails", answer(null, 500), { outcome: "refused" }],
  ["can't be reached", unreachable("ECONNREFUSED"), { outcome: "refused" }],
  ["may have taken it before its gateway gave up", answer(null, 504), { outcome: "done" }],
  ["may have taken it before the connection broke", unreachable("ECONNRESET"), { outcome: "done" }],
  ["never answers", async () => { throw new DOMException("", "TimeoutError"); }, { outcome: "done" }],
  ["answers something else", answer("?"), { outcome: "done" }],
])("sending when Expo %s", async (_, respond, outcome) => {
  expo.mockImplementation(respond);
  expect(await report({ messages: [message] })).toEqual([{ id: "delivery", ...outcome }]);
});

test("receipts: delivered, gone, refused, and not known yet", async () => {
  expo.mockImplementation(answer({ a: { status: "ok" }, b: error("DeviceNotRegistered"), c: error("MessageRateExceeded") }));
  expect(await report({ receipts: ["a", "b", "c", "d"].map((ticket) => ({ id: `delivery-${ticket}`, ticket })) })).toEqual([
    { id: "delivery-a", outcome: "done" },
    { id: "delivery-b", outcome: "gone" },
    { id: "delivery-c", outcome: "refused" },
  ]);
});

test.each([
  ["es", "win", "Partido registrado en Los jueves", "Has ganado. Nivel Elo: 1512 (+12)"],
  ["en", "loss", "Match logged in Los jueves", "You lost. Elo rating: 1512 (+12)"],
  ["ca", "draw", "Partit registrat a Los jueves", "Heu empatat. Nivell Elo: 1512 (+12)"],
])("the text is in the phone's language: %s", async (locale, result, title, body) => {
  expo.mockImplementation(answer({ status: "ok", id: "ticket" }));
  await report({ messages: [{ ...message, locale, content: { ...message.content, result } }] });
  expect(JSON.parse(expo.mock.calls[0][1]?.body as string)).toEqual({
    to: "ExponentPushToken[a]",
    title,
    body,
    sound: "default",
    data: { kind: "match_recorded", groupId: "group", subjectId: "match" },
  });
});
