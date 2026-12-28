import * as Sentry from "@sentry/nextjs";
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
  content: { group: "Los jueves", result: "win", ratingBefore: 1500.4, ratingAfter: 1511.46, canVote: false },
};

const expo = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", expo);
});
afterEach(() => {
  vi.unstubAllGlobals();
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

// MAR-836: the database can hand out a kind added after this code was deployed.
test("a kind this code doesn't know is reported and tried again later, and the others are sent", async () => {
  const captureException = vi.spyOn(Sentry, "captureException");
  expo.mockImplementation(answer({ status: "ok", id: "ticket" }));
  expect(await report({ messages: [{ ...message, id: "unknown", kind: "from_the_future" }, message] })).toEqual([
    { id: "unknown", outcome: "refused" },
    { id: "delivery", outcome: "accepted", ticket: "ticket" },
  ]);
  expect(captureException).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "Can't read a notification: from_the_future" }), expect.anything(),
  );
});

test("receipts: delivered, gone, refused, and not known yet", async () => {
  expo.mockImplementation(answer({ a: { status: "ok" }, b: error("DeviceNotRegistered"), c: error("MessageRateExceeded") }));
  expect(await report({ receipts: ["a", "b", "c", "d"].map((ticket) => ({ id: `delivery-${ticket}`, ticket })) })).toEqual([
    { id: "delivery-a", outcome: "done" },
    { id: "delivery-b", outcome: "gone" },
    { id: "delivery-c", outcome: "refused" },
  ]);
});

test("a message has the numbers the match shows, in the phone's language", async () => {
  expo.mockImplementation(answer({ status: "ok", id: "ticket" }));
  await report({ messages: [{ ...message, locale: "en" }] });
  expect(JSON.parse(expo.mock.calls[0][1]?.body as string)).toEqual({
    to: "ExponentPushToken[a]",
    title: "Match logged in Los jueves",
    body: "You won. Elo rating: 1512 (+12)",
    sound: "default",
    data: { kind: "match_recorded", groupId: "group", subjectId: "match" },
  });
});

test.each([
  ["match_recorded", { ...message.content, canVote: true }, "Partido registrado en Los jueves",
    "Has ganado. Nivel Elo: 1512 (+12) ¡Vota al MVP!"],
  ["voting_open", { group: "Los jueves" }, "¡Vota al MVP!", "Los jueves: ¿quién fue el mejor del partido?"],
  ["friend_joined", { group: "Los jueves", members: 6, players: ["Ana", "Leo"] }, "Ana y Leo ya están en el grupo",
    "Los jueves: ya sois 6."],
  ["admin_handover", { group: "Los jueves" }, "Ahora eres admin de Los jueves",
    "El único admin eliminó su cuenta y eres quien lleva más tiempo en el grupo."],
  ["friend_joined", { group: "Los jueves", members: 5, players: [] }, "Hay gente nueva en el grupo", "Los jueves: ya sois 5."],
])("%s says what happened", async (kind, content, title, body) => {
  expo.mockImplementation(answer({ status: "ok", id: "ticket" }));
  await report({ messages: [{ ...message, kind, content }] });
  expect(JSON.parse(expo.mock.calls[0][1]?.body as string)).toMatchObject({ title, body });
});

test.each([
  ["scheduled_match_signup", { spotsLeft: 1, players: ["Ana", "Leo"] }, "Ana y Leo se han apuntado",
    "Los jueves: jue, 31 dic, 20:30 · Club Norte · Pista 3. Queda 1 plaza."],
  ["scheduled_match_full", { spotsLeft: 0, players: ["Ana", "Leo", "Pau"], place: null, courtNumber: null }, "¡Partido completo!",
    "Los jueves: jue, 31 dic, 20:30. Juegas con Ana, Leo y Pau."],
  ["scheduled_match_reminder", { timeZone: "America/New_York" }, "Tu partido empieza pronto",
    "Los jueves: jue, 31 dic, 14:30 · Club Norte · Pista 3"],
])("%s says when it is in the group's time, wherever this runs", async (kind, content, title, body) => {
  expo.mockImplementation(answer({ status: "ok", id: "ticket" }));
  await report({
    messages: [{
      ...message,
      kind,
      content: {
        group: "Los jueves", timeZone: "Europe/Madrid", startsAt: "2026-12-31T19:30:00+00:00",
        place: "Club Norte", courtNumber: 3, spotsLeft: 2, players: [], ...content,
      },
    }],
  });
  expect(JSON.parse(expo.mock.calls[0][1]?.body as string)).toMatchObject({
    title, body, data: { kind, groupId: "group", subjectId: "match" },
  });
});

test.each([
  ["season_closing", {}, "La temporada T4 2026 se cierra pronto",
    "Los jueves: vas 2.º. Registra antes del final del 7 de enero los partidos que falten."],
  ["season_closed", {}, "Se ha cerrado la temporada T4 2026", "Los jueves: has quedado 2.º."],
  ["season_closed", { rank: 1, awards: ["podium", "on_fire", "champion"] }, "Se ha cerrado la temporada T4 2026",
    "Los jueves: has quedado 1.º. Trofeos: Campeón de la temporada y En racha."],
  ["season_overtaken", { players: ["Ana", "Leo"] }, "Ana y Leo te han adelantado", "Los jueves: ahora vas 2.º en la temporada T4 2026."],
])("%s says how the season is going", async (kind, content, title, body) => {
  expo.mockImplementation(answer({ status: "ok", id: "ticket" }));
  await report({
    messages: [{
      ...message,
      kind,
      content: {
        group: "Los jueves", timeZone: "Europe/Madrid", year: 2026, quarter: 4, closesAt: "2027-01-07T23:00:00+00:00",
        rank: 2, awards: [], players: [], ...content,
      },
    }],
  });
  expect(JSON.parse(expo.mock.calls[0][1]?.body as string)).toMatchObject({
    title, body, data: { kind, groupId: "group", subjectId: "match", season: "2026-Q4" },
  });
});
