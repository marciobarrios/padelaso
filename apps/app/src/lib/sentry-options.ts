import type { ErrorEvent, EventHint, getClient } from "@sentry/nextjs";

// Invite links carry secrets: the group code (/join/CODE, /partido/CODE/MATCH, and the
// invite_code=eq.CODE filter the join page sends to PostgREST) and a personal
// invite token (?p=TOKEN, MAR-309). They also travel URL-encoded, once or
// more, inside sign-in redirects (next=, redirectTo=, redirect_to=).
const SLASH = String.raw`(?:/|%(?:25)*2F)`;
const INVITE_CODE = new RegExp(String.raw`(${SLASH}(?:join|partido)${SLASH})[^/?#&%\s"'<>[\]\\]+`, "gi");
const INVITE_PARAM = new RegExp(
  String.raw`(^|[?&]|%(?:25)*3F|%(?:25)*26)((?:p|invite_code)(?:=|%(?:25)*3D))[^&#%\s"'<>\\]+`,
  "gi",
);

/**
 * Replaces invite codes and personal invite tokens with "[Filtered]" in a
 * string, or in every string inside an object or array (changed in place).
 */
export function scrubInviteSecrets<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === "string") {
    return value.replace(INVITE_CODE, "$1[Filtered]").replace(INVITE_PARAM, "$1$2[Filtered]") as T;
  }
  if (value === null || typeof value !== "object" || ArrayBuffer.isView(value) || seen.has(value)) return value;
  seen.add(value);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const scrubbed = scrubInviteSecrets(record[key], seen);
    if (scrubbed !== record[key]) record[key] = scrubbed;
  }
  return value;
}

/**
 * Scrubs an outgoing envelope in place: its headers, its event items, and its
 * text items (fixing each changed item's byte length), such as a replay
 * recording with rrweb's page href and DOM attributes.
 */
export function scrubEnvelope<E>(envelope: E): E {
  const [headers, items] = envelope as unknown as [unknown, [{ length?: number }, unknown][]];
  scrubInviteSecrets(headers);
  for (const item of items) {
    if (typeof item[1] !== "string") {
      scrubInviteSecrets(item[1]);
      continue;
    }
    const scrubbed = scrubInviteSecrets(item[1]);
    if (scrubbed === item[1]) continue;
    item[1] = scrubbed;
    if (item[0].length !== undefined) item[0].length = new TextEncoder().encode(scrubbed).length;
  }
  return envelope;
}

// Scrubs what each runtime sends, after the SDK drops its internal metadata
// (scrubbing events earlier reaches live SDK objects). Replays skip this
// hook, so the browser also scrubs them in its transport.
const inviteSecretsIntegration = {
  name: "InviteSecrets",
  setup: (client: NonNullable<ReturnType<typeof getClient>>) => {
    client.on("beforeEnvelope", scrubEnvelope);
  },
};

// Supabase rejects with plain objects, which the browser SDK titles with their keys. Every failed
// write is also captured from the same line, so the code keeps different failures in separate issues.
function nameDatabaseError(event: ErrorEvent, error: unknown) {
  const exception = event.exception?.values?.[0];
  if (!exception || !error || Object.getPrototypeOf(error) !== Object.prototype) return;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof message !== "string" || !message) return;
  exception.value = code ? `${message} (${code})` : message;
  // Sentry titles a synthetic error with a function's name and ignores its message.
  if (exception.mechanism) exception.mechanism.synthetic = false;
  event.fingerprint ??= ["{{ default }}", String(code || "no code")];
}

// Bound both repeated failures and storms of distinct errors per runtime/tab.
// This is intentionally in-memory: a new server instance gets a fresh budget.
export function createBeforeSend() {
  let windowStartedAt = 0;
  let sent = 0;
  const seen = new Set<string>();

  return (event: ErrorEvent, hint?: EventHint): ErrorEvent | null => {
    nameDatabaseError(event, hint?.originalException);
    const now = Date.now();
    if (now - windowStartedAt >= 60_000) {
      windowStartedAt = now;
      sent = 0;
      seen.clear();
    }
    const exception = event.exception?.values?.[0];
    const key = JSON.stringify([
      event.fingerprint,
      exception?.type,
      exception?.value ?? event.message,
      exception?.stacktrace?.frames?.slice(-3),
    ]);
    if (sent >= 20 || seen.has(key)) return null;
    seen.add(key);
    sent += 1;
    return event;
  };
}

export const sentryOptions = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 0,
  sendDefaultPii: false,
  beforeSend: createBeforeSend(),
  integrations: [inviteSecretsIntegration],
};
