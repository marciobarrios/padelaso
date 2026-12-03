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

type Catalog = { [key: string]: string | Catalog };

/**
 * A catalog with Spanish under it: every message `translated` lacks falls back
 * to Spanish, the source, instead of showing a key.
 */
export function withFallback<T extends Catalog>(spanish: T, translated: Catalog): T {
  const merged: Catalog = { ...spanish };
  for (const [key, value] of Object.entries(translated)) {
    const source = spanish[key];
    if (typeof value === "string" && typeof source === "string") merged[key] = value;
    else if (typeof value === "object" && typeof source === "object") merged[key] = withFallback(source, value);
  }
  return merged as T;
}
