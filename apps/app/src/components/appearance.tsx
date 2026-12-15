"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

type Theme = "system" | "light" | "dark";

const AppearanceContext = createContext<{
  theme: Theme;
  choose: (theme: Theme) => void;
} | null>(null);

export function AppearanceProvider({ initial, children }: { initial: Theme; children: ReactNode }) {
  const [theme, setTheme] = useState(initial);

  function choose(value: Theme) {
    document.documentElement.dataset.theme = value;
    document.cookie = `padelaso_appearance=${value};path=/;max-age=31536000;samesite=lax`;
    setTheme(value);
  }

  return (
    <AppearanceContext value={{ theme, choose }}>
      {theme !== "dark" && (
        <meta name="theme-color" media={theme === "system" ? "(prefers-color-scheme: light)" : undefined} content="#2f57f5" />
      )}
      {theme !== "light" && (
        <meta name="theme-color" media={theme === "system" ? "(prefers-color-scheme: dark)" : undefined} content="#1f3fd0" />
      )}
      {children}
    </AppearanceContext>
  );
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error("Missing AppearanceProvider");
  return context;
}
