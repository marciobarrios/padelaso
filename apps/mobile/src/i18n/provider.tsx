import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import { getLocales, useCalendars, useLocales } from "expo-localization";
import { IntlProvider } from "use-intl";
import type { Locale } from "@padelaso/i18n";
import type { LocalePreference } from "@padelaso/data/contracts";
import { getMyLocalePreference, setMyLocalePreference } from "@padelaso/data/queries";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { catalogs } from "./catalogs";
import { resolveLocale } from "./locale";

/** The language setting, for the picker in settings (MAR-324). */
export interface LanguageSetting {
  /**
   * The language saved in the account, `null` for Automático, or `undefined`
   * while it loads or when nobody is signed in.
   */
  saved: LocalePreference | undefined;
  /** The language Automático resolves to: the phone's. */
  automatic: Locale;
  /** Saves a language in the account and switches to it. Rejects when the save fails. */
  choose: (locale: LocalePreference) => Promise<void>;
}

const LanguageSettingContext = createContext<LanguageSetting | null>(null);

/** The language setting. Only inside LocaleProvider. */
export function useLanguageSetting(): LanguageSetting {
  const setting = useContext(LanguageSettingContext);
  if (!setting) throw new Error("useLanguageSetting needs LocaleProvider");
  return setting;
}

/**
 * Picks the language (account, then the phone, then Spanish) and provides it
 * with use-intl. A language change in the phone's settings or in the account
 * applies on the next return to the app, without a reinstall; one made in
 * settings applies at once. Inside AuthProvider: it reads the signed-in
 * user's saved language.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const foreground = useForegroundCount();
  const device = useDeviceLanguages(foreground);
  const { saved, choose } = useAccountLocale(foreground);
  const locale = resolveLocale(saved ?? null, device);
  const automatic = resolveLocale(null, device);
  const setting = useMemo(() => ({ saved, automatic, choose }), [saved, automatic, choose]);
  const [{ timeZone }] = useCalendars();
  return (
    <LanguageSettingContext.Provider value={setting}>
      <IntlProvider locale={locale} messages={catalogs[locale]} timeZone={timeZone ?? undefined}>
        {children}
      </IntlProvider>
    </LanguageSettingContext.Provider>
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
 * The language saved in the signed-in account (`null` for Automático;
 * `undefined` signed out, in sample mode or before it loads), and a way to
 * save another. A failed read keeps the last one known.
 */
function useAccountLocale(foreground: number) {
  const userId = useAuth().state.session?.user.id;
  const [saved, setSaved] = useState<{ userId: string; locale: LocalePreference } | null>(null);
  // Only the latest read may set the language, and a save makes earlier
  // reads stale: a read in flight must not bring the old language back.
  const latest = useRef(0);
  const saves = useRef(0);
  const currentUser = useRef(userId);
  useEffect(() => {
    currentUser.current = userId;
  }, [userId]);
  useEffect(() => {
    if (!supabase || !userId) return;
    const request = ++latest.current;
    getMyLocalePreference(supabase).then(
      (locale) => request === latest.current && setSaved({ userId, locale }),
      () => {},
    );
  }, [userId, foreground]);
  const choose = useCallback(
    async (locale: LocalePreference) => {
      if (!supabase || !userId) throw new Error("Saving a language needs a signed-in account");
      const save = ++saves.current;
      await setMyLocalePreference(supabase, locale);
      // A save that ends after a newer one, or after a switch to another
      // account, doesn't count here.
      if (save !== saves.current || currentUser.current !== userId) return;
      // A saved choice wins over any read still in flight.
      latest.current++;
      setSaved({ userId, locale });
    },
    [userId],
  );
  return { saved: saved && saved.userId === userId ? saved.locale : undefined, choose };
}
