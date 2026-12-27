import { roundRating } from "@padelaso/domain/elo";
import { formatEloChange, shownElo, shownEloChange } from "@padelaso/domain/elo-display";
import { locales } from "@padelaso/i18n";
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as z from "zod";
import { getTranslator } from "@/i18n/translator";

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

const claimSchema = z.object({
  messages: z.array(
    z.object({
      id: z.string(),
      token: z.string(),
      locale: z.enum(locales),
      kind: z.literal("match_recorded"),
      groupId: z.string(),
      subjectId: z.string(),
      content: z.object({
        group: z.string(),
        result: z.enum(["win", "draw", "loss"]),
        ratingBefore: z.number(),
        ratingAfter: z.number(),
      }),
    }),
  ),
  receipts: z.array(z.object({ id: z.string(), ticket: z.string() })),
});

type Notification = z.infer<typeof claimSchema>["messages"][number];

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
      Promise.all(messages.map(async (message) => ({ id: message.id, ...(await send(message)) }))),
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

/** The title and text, in the phone's language. Only about the person it's for. */
async function textOf({ locale, content }: Notification) {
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
    }),
  };
}

/** One request per message: a phone with a bad token can't spoil the others'. */
async function send(message: Notification): Promise<Outcome> {
  let response: Response;
  try {
    response = await post("send", {
      to: message.token,
      ...(await textOf(message)),
      sound: "default",
      data: { kind: message.kind, groupId: message.groupId, subjectId: message.subjectId },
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
