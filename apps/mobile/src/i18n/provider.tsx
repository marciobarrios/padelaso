import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { getLocales, useCalendars, useLocales } from "expo-localization";
import { IntlProvider } from "use-intl";
import type { Locale } from "@padelaso/i18n";
import type { LocalePreference } from "@padelaso/data/contracts";
import { getMyLocalePreference } from "@padelaso/data/queries";
import spanish from "@padelaso/i18n/messages/es.json";
import english from "@padelaso/i18n/messages/en.json";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { resolveLocale, withFallback } from "./locale";

// Both catalogs ship in the bundle; English falls back to Spanish message by message.
const catalogs = { es: spanish, en: withFallback(spanish, english) } satisfies Record<Locale, typeof spanish>;

/**
 * Picks the language (account, then the phone, then Spanish) and provides it
 * with use-intl. A language change in the phone's settings or in the account
 * applies on the next return to the app, without a reinstall. Inside
 * AuthProvider: it reads the signed-in user's saved language.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const foreground = useForegroundCount();
  const device = useDeviceLanguages(foreground);
  const account = useAccountLocale(foreground);
  const locale = resolveLocale(account, device);
  const [{ timeZone }] = useCalendars();
  return (
    <IntlProvider locale={locale} messages={catalogs[locale]} timeZone={timeZone ?? undefined}>
      {children}
    </IntlProvider>
  );
}

/** Counts returns to the foreground, so settings changed meanwhile are read again. */
function useForegroundCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setCount((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  return count;
}

/** The phone's languages, most preferred first; the language chosen for Padelaso leads. */
function useDeviceLanguages(foreground: number) {
  // useLocales re-renders when the system reports a change; the foreground
  // count reads them again in case a change came while the app was away.
  const reported = useLocales();
  return useMemo(
    () => (foreground > 0 ? getLocales() : reported).map((locale) => locale.languageTag),
    [reported, foreground],
  );
}

/**
 * The language saved in the signed-in account, or null (Automático, signed
 * out, sample mode, not loaded yet). A failed read keeps the last one known.
 */
function useAccountLocale(foreground: number): LocalePreference {
  const userId = useAuth().state.session?.user.id;
  const [saved, setSaved] = useState<{ userId: string; locale: LocalePreference } | null>(null);
  useEffect(() => {
    if (!supabase || !userId) return;
    let current = true;
    getMyLocalePreference(supabase).then(
      (locale) => current && setSaved({ userId, locale }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [userId, foreground]);
  return saved && saved.userId === userId ? saved.locale : null;
}
