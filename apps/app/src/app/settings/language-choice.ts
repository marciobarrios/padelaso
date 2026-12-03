import { isLocale } from "@padelaso/i18n";
import type { LocalePreference } from "@padelaso/data/contracts";

/** The form value for Automático: no saved language. */
export const AUTOMATIC = "auto";

/** What the last save did: nothing yet, saved, or failed. */
export type LanguageSaveState = "idle" | "saved" | "failed";

/**
 * The language picked in the settings form: a supported code, `null` for
 * Automático, or `undefined` for anything else (a forged or stale value).
 */
export function parseLanguageChoice(value: FormDataEntryValue | null): LocalePreference | undefined {
  if (value === AUTOMATIC) return null;
  return isLocale(value) ? value : undefined;
}
