import * as Sentry from "@sentry/nextjs";
import type { Locale } from "@padelaso/i18n";
import type { Messages } from "@padelaso/i18n/types";
import { getUserLocalePreference } from "@padelaso/data/queries";
import { resolveLocale } from "@/i18n/locale";
import { getTranslator } from "@/i18n/translator";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";

// The Shortcut's replies (`spoken`, read aloud by Siri) follow its owner's
// language. Its voice phrases and picker labels stay Spanish: the Shortcut sends
// them back, and the server matches them against the Spanish names.

/** A sentence the Shortcut reads aloud. */
export type SpokenKey = keyof Messages["shortcut"]["spoken"];

/**
 * The reply language, resolved on first use and then reused: the token
 * owner's saved setting, then the request's `Accept-Language` (the phone's
 * languages), then Spanish. Without a verified owner, only the header counts.
 * A failed read of the setting counts as Automático.
 */
export function shortcutLanguage(request: Request, ownerId: string | null): () => Promise<Locale> {
  let locale: Promise<Locale> | undefined;
  return () => (locale ??= resolveShortcutLocale(request, ownerId));
}

async function resolveShortcutLocale(request: Request, ownerId: string | null): Promise<Locale> {
  let account: Locale | null = null;
  if (ownerId) {
    try {
      account = await getUserLocalePreference(createAdminSupabaseClient(), ownerId);
    } catch (error) {
      Sentry.captureException(error, { tags: { operation: "shortcut-locale" } });
    }
  }
  return resolveLocale({ account, acceptLanguage: request.headers.get("accept-language") });
}

/** A failed Shortcut request: `error` stays as it was, `spoken` is in the reply language. */
export async function shortcutFailure(
  language: () => Promise<Locale>,
  status: number,
  error: string,
  spoken: Exclude<SpokenKey, "eventSaved" | "somePlayer">,
  init: { headers?: Record<string, string>; extra?: Record<string, unknown> } = {},
): Promise<Response> {
  const t = await getTranslator(await language());
  return Response.json(
    { ok: false, error, ...init.extra, spoken: t(`shortcut.spoken.${spoken}`) },
    { status, headers: init.headers },
  );
}
