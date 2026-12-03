import type { SupabaseClient } from "@supabase/supabase-js";
import * as Sentry from "@sentry/nextjs";
import type { Locale } from "@padelaso/i18n";
import { getMyLocalePreference } from "@padelaso/data/queries";
import { resolveLocale } from "@/i18n/locale";

/**
 * The language the tools write their labels in (event, season and award
 * names): the user's saved setting (MAR-317), read with their own OAuth token,
 * then the assistant client's `Accept-Language`, then Spanish. A failed read
 * counts as Automático, so the tool still answers.
 */
export async function toolLocale(client: SupabaseClient, request: Request | undefined): Promise<Locale> {
  let account: Locale | null = null;
  try {
    account = await getMyLocalePreference(client);
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "mcp-locale" } });
  }
  return resolveLocale({ account, acceptLanguage: request?.headers.get("accept-language") });
}
