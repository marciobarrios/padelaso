import { roundRating } from "@padelaso/domain/elo";
import { formatEloChange, shownElo, shownEloChange } from "@padelaso/domain/elo-display";
import { SEASON_AWARD_TYPES } from "@padelaso/domain/season-awards";
import { ordinal, seasonLastDay, seasonShortName } from "@padelaso/domain/season-copy";
import { awardName } from "@padelaso/domain/season-recap";
import { seasonKeyOf } from "@padelaso/domain/seasons";
import { locales } from "@padelaso/i18n";
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as z from "zod";
import { matchTime, shortMatchDay } from "@/i18n/config";
import { getFormatter, getMessageWriter, getTranslator } from "@/i18n/translator";

/*
 * Sends the notifications the database hands out (MAR-819), through Expo's
 * push service: https://docs.expo.dev/push-notifications/sending-notifications/
 *
 * A claimed notification is never handed out again unless this reports it as
 * refused, so only report that when Expo surely didn't take it.
 */

const EXPO = "https://exp.host/--/api/v2/push";
/** The route has 60 seconds; a round takes up to 20. The rest waits a minute. */
const STOP_CLAIMING_AFTER_MS = 35_000;

const deliverySchema = z.object({
  id: z.string(),
  token: z.string(),
  locale: z.enum(locales),
  groupId: z.string(),
  subjectId: z.string(),
});

/** What each kind says, from private.notification_content. */
const messageSchema = z.discriminatedUnion("kind", [
  deliverySchema.extend({
    kind: z.literal("match_recorded"),
    content: z.object({
      group: z.string(),
      result: z.enum(["win", "draw", "loss"]),
      ratingBefore: z.number(),
      ratingAfter: z.number(),
      canVote: z.boolean(),
    }),
  }),
  deliverySchema.extend({
    kind: z.enum(["voting_open", "admin_handover"]),
    content: z.object({ group: z.string() }),
  }),
  deliverySchema.extend({
    kind: z.literal("friend_joined"),
    content: z.object({ group: z.string(), members: z.number(), players: z.array(z.string()) }),
  }),
  deliverySchema.extend({
    kind: z.enum(["scheduled_match_signup", "scheduled_match_full", "scheduled_match_reminder"]),
    content: z.object({
      group: z.string(),
      timeZone: z.string(),
      startsAt: z.string(),
      place: z.string().nullable(),
      courtNumber: z.number().nullable(),
      spotsLeft: z.number(),
      players: z.array(z.string()),
    }),
  }),
  deliverySchema.extend({
    kind: z.enum(["season_closing", "season_closed", "season_overtaken"]),
    content: z.object({
      group: z.string(),
      timeZone: z.string(),
      year: z.number(),
      quarter: z.literal([1, 2, 3, 4]),
      closesAt: z.string(),
      rank: z.number(),
      awards: z.array(z.enum(SEASON_AWARD_TYPES)),
      players: z.array(z.string()),
    }),
  }),
]);

const claimSchema = z.object({
  // Each is read on its own, by `deliver`: one that can't be read mustn't stop the others.
  messages: z.array(z.looseObject({ id: z.string(), kind: z.string() })),
  receipts: z.array(z.object({ id: z.string(), ticket: z.string() })),
});

type Notification = z.infer<typeof messageSchema>;

/** An Expo ticket (it took the message) or receipt (Apple or Google did). */
const answerSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), id: z.string().optional() }),
  z.object({
    status: z.literal("error"),
    message: z.string().optional(),
    details: z.object({ error: z.string().optional() }).optional(),
  }),
]);

/** See public.record_notification_results. */
type Outcome =
  | { outcome: "accepted"; ticket: string }
  | { outcome: "refused" | "gone" | "done" };

/** Sends what's due. False when the database doesn't know `key`. */
export async function sendDueNotifications(admin: SupabaseClient, key: string): Promise<boolean> {
  const started = Date.now();
  do {
    const { data, error } = await admin.rpc("claim_notifications", { p_key: key });
    if (error?.code === "42501") return false;
    if (error) throw error;
    const { messages, receipts } = claimSchema.parse(data);
    if (messages.length === 0 && receipts.length === 0) break;

    const [sent, checked] = await Promise.all([
      Promise.all(messages.map(async (message) => ({ id: message.id, ...(await deliver(message)) }))),
      checkReceipts(receipts),
    ]);
    const { error: recordError } = await admin.rpc("record_notification_results", {
      p_key: key,
      p_results: [...sent, ...checked],
    });
    if (recordError) throw recordError;
  } while (Date.now() - started < STOP_CLAIMING_AFTER_MS);
  return true;
}

/** The database can know a kind this code doesn't yet: a retry may find the code that does. */
async function deliver(claimed: z.infer<typeof claimSchema>["messages"][number]): Promise<Outcome> {
  const { data: message, error } = messageSchema.safeParse(claimed);
  return message ? send(message) : failed(new Error(`Can't read a notification: ${claimed.kind}`, { cause: error }), true);
}

/** The title and text, in the phone's language. */
async function textOf(message: Notification) {
  switch (message.kind) {
    case "match_recorded":
      return matchRecordedText(message);
    case "voting_open": {
      const t = await getTranslator(message.locale);
      return { title: t("notifications.votingOpen.title"), body: t("notifications.votingOpen.body", message.content) };
    }
    case "admin_handover": {
      const t = await getTranslator(message.locale);
      return { title: t("notifications.adminHandover.title", message.content), body: t("notifications.adminHandover.body") };
    }
    case "friend_joined": {
      const { locale, content: { group, members, players } } = message;
      const t = await getTranslator(locale);
      return {
        title: t("notifications.friendJoined.title", { count: players.length, players: getFormatter(locale).list(players) }),
        body: t("notifications.friendJoined.body", { group, members }),
      };
    }
    case "season_closing":
    case "season_closed":
    case "season_overtaken":
      return seasonText(message);
    default:
      return scheduledMatchText(message);
  }
}

async function matchRecordedText({ locale, content }: Extract<Notification, { kind: "match_recorded" }>) {
  const t = await getTranslator(locale);
  // As getGroupElo reads them, so these are the numbers the match shows.
  const ratingBefore = roundRating(content.ratingBefore);
  const ratingAfter = roundRating(content.ratingAfter);
  return {
    title: t("notifications.matchRecorded.title", { group: content.group }),
    body: t("notifications.matchRecorded.body", {
      result: content.result,
      rating: shownElo(ratingAfter),
      change: formatEloChange(shownEloChange({ ratingBefore, ratingAfter })),
      canVote: content.canVote ? "yes" : "no",
    }),
  };
}

async function scheduledMatchText({
  locale,
  kind,
  content: { group, timeZone, startsAt, place, courtNumber, spotsLeft, players },
}: Extract<Notification, { kind: `scheduled_match_${string}` }>) {
  const t = await getTranslator(locale);
  const format = getFormatter(locale);
  // The group's time: the server doesn't know the phone's.
  const when = format.dateTime(new Date(startsAt), { ...shortMatchDay, ...matchTime, timeZone });
  const match = [when, place, courtNumber && t("matches.card.court", { number: courtNumber })].filter(Boolean).join(" · ");
  const names = { count: players.length, players: format.list(players) };
  switch (kind) {
    case "scheduled_match_signup":
      return {
        title: t("notifications.scheduledMatch.signup.title", names),
        body: t("notifications.scheduledMatch.signup.body", { group, match, spotsLeft }),
      };
    case "scheduled_match_full":
      return {
        title: t("notifications.scheduledMatch.full.title"),
        body: t("notifications.scheduledMatch.full.body", { group, match, ...names }),
      };
    case "scheduled_match_reminder":
      return {
        title: t("notifications.scheduledMatch.reminder.title"),
        body: t("notifications.scheduledMatch.reminder.body", { group, match }),
      };
  }
}

async function seasonText({ locale, kind, content }: Extract<Notification, { kind: `season_${string}` }>) {
  const t = await getTranslator(locale);
  const write = await getMessageWriter(locale);
  const format = getFormatter(locale);
  const { group, timeZone: timezone, closesAt, players } = content;
  const season = write(seasonShortName(content));
  const rank = write(ordinal(content.rank));
  switch (kind) {
    case "season_closing":
      return {
        title: t("notifications.seasonClosing.title", { season }),
        body: t("notifications.seasonClosing.body", { group, rank, lastDay: seasonLastDay({ closesAt, timezone }, locale) }),
      };
    case "season_closed": {
      // A champion is always on the podium too.
      const awards = SEASON_AWARD_TYPES.filter(
        (award) => content.awards.includes(award) && !(award === "podium" && content.awards.includes("champion")),
      );
      return {
        title: t("notifications.seasonClosed.title", { season }),
        body: t("notifications.seasonClosed.body", {
          group, rank, count: awards.length, awards: format.list(awards.map((award) => write(awardName(award)))),
        }),
      };
    }
    case "season_overtaken":
      return {
        title: t("notifications.seasonOvertaken.title", { count: players.length, players: format.list(players) }),
        body: t("notifications.seasonOvertaken.body", { group, rank, season }),
      };
  }
}

/** One request per message: a phone with a bad token can't spoil the others'. */
async function send(message: Notification): Promise<Outcome> {
  let response: Response;
  try {
    response = await post("send", {
      to: message.token,
      ...(await textOf(message)),
      sound: "default",
      data: {
        kind: message.kind,
        groupId: message.groupId,
        subjectId: message.subjectId,
        // The app opens a season by its quarter («2026-Q4»), not its id.
        ...("quarter" in message.content && { season: seasonKeyOf(message.content) }),
      },
    });
  } catch (error) {
    return failed(error, neverConnected(error));
  }
  // A 502 or 504 comes from in front of Expo, which may have taken it.
  if (!response.ok) return failed(new Error(`Expo answered ${response.status}`), ![502, 504].includes(response.status));

  try {
    const { data } = z.object({ data: answerSchema }).parse(await response.json());
    if (data.status === "error") return refusal(data);
    return data.id ? { outcome: "accepted", ticket: data.id } : { outcome: "done" };
  } catch (error) {
    return failed(error, false);
  }
}

/** Those Expo knows about by now. The database asks again about the rest. */
async function checkReceipts(receipts: { id: string; ticket: string }[]) {
  if (receipts.length === 0) return [];
  try {
    const response = await post("getReceipts", { ids: receipts.map(({ ticket }) => ticket) });
    if (!response.ok) throw new Error(`Expo answered ${response.status}`);
    const { data } = z.object({ data: z.record(z.string(), answerSchema) }).parse(await response.json());
    return receipts.flatMap(({ id, ticket }) => {
      const receipt = data[ticket];
      if (!receipt) return [];
      return [{ id, ...(receipt.status === "ok" ? { outcome: "done" as const } : refusal(receipt)) }];
    });
  } catch (error) {
    reportError(error);
    return [];
  }
}

function refusal({ message, details }: Extract<z.infer<typeof answerSchema>, { status: "error" }>): Outcome {
  if (details?.error === "DeviceNotRegistered") return { outcome: "gone" };
  // The message can quote the phone's token.
  reportError(new Error(`Notification refused: ${details?.error ?? message?.replace(/\[[^\]]*\]/g, "[…]")}`));
  return { outcome: "refused" };
}

function failed(error: unknown, surelyNotSent: boolean): Outcome {
  reportError(error);
  return { outcome: surelyNotSent ? "refused" : "done" };
}

function reportError(error: unknown) {
  Sentry.captureException(error, { tags: { operation: "send-notification" } });
}

function post(path: string, body: object) {
  return fetch(`${EXPO}/${path}`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

/** Whether a failed fetch never reached the server, so nothing was sent. */
function neverConnected(error: unknown) {
  const cause = error instanceof Error ? (error.cause as { code?: string } | undefined) : undefined;
  return ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"].includes(cause?.code ?? "");
}
