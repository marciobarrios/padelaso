import type { Locale } from "@padelaso/i18n";
import { resolveLocale } from "@/i18n/locale";

/**
 * The language the tools write their labels in (event, season and award
 * names): the assistant client's `Accept-Language`, else Spanish.
 *
 * The saved setting (MAR-317) isn't read yet: OAuth tokens have no access to
 * `user_preferences`, so every account counts as Automático here.
 */
export function toolLocale(request: Request | undefined): Locale {
  return resolveLocale({ account: null, acceptLanguage: request?.headers.get("accept-language") });
}
