import { matchLocale, type Locale } from "@padelaso/i18n";
import type { LocalePreference } from "@padelaso/data/contracts";

/**
 * The app's language, in the agreed order: the language saved in the account,
 * then the phone's languages (iOS and Android list the language chosen for
 * Padelaso in the phone's settings first), then Spanish. `account` is null on
 * Automático, signed out or before it has loaded.
 */
export function resolveLocale(account: LocalePreference, device: readonly string[]): Locale {
  return matchLocale(account ? [account, ...device] : device);
}
