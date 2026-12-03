export type ThemeFamily = "default" | "gameboy" | "sega" | "zelda";
export type ThemeMode = "light" | "dark";
export type ResolvedTheme = `${ThemeFamily}-${ThemeMode}`;
export type ThemePreference = ResolvedTheme | "system";

export const STORAGE_KEY = "padelaso-theme";

/** Each option's name comes from `settings.theme` in the messages. */
export type ThemeOption =
  | { id: Exclude<ThemePreference, "system">; family: ThemeFamily; mode: ThemeMode }
  | { id: "system"; family: "system"; mode: "auto" };

export const THEME_OPTIONS: ThemeOption[] = [
  { id: "default-dark", family: "default", mode: "dark" },
  { id: "default-light", family: "default", mode: "light" },
  { id: "system", family: "system", mode: "auto" },
  { id: "gameboy-light", family: "gameboy", mode: "light" },
  { id: "gameboy-dark", family: "gameboy", mode: "dark" },
  { id: "sega-light", family: "sega", mode: "light" },
  { id: "sega-dark", family: "sega", mode: "dark" },
  { id: "zelda-light", family: "zelda", mode: "light" },
  { id: "zelda-dark", family: "zelda", mode: "dark" },
];

export const DEFAULT_PREFERENCE: ThemePreference = "default-dark";

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "default-dark" : "default-light";
  }
  return preference;
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" &&
    (value === "system" || THEME_OPTIONS.some((o) => o.id === value))
  );
}
