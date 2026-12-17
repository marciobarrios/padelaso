import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { Appearance, useColorScheme } from "react-native";
import * as SecureStore from "expo-secure-store";

const key = "padelaso.appearance";
type Mode = "system" | "light" | "dark";

function readMode(): Mode {
  try {
    const saved = SecureStore.getItem(key);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // The device may still be locked.
  }
  return "system";
}

const AppearanceContext = createContext<{ mode: Mode; choose: (value: Mode) => void }>({
  mode: "system",
  choose: () => {},
});

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState(readMode);
  useLayoutEffect(() => {
    // Match native dialogs and controls to the app without changing the device.
    Appearance.setColorScheme(mode === "system" ? "auto" : mode);
  }, [mode]);

  function choose(value: Mode) {
    setMode(value);
    try {
      SecureStore.setItem(key, value);
    } catch {
      // The selection still applies for this session without device storage.
    }
  }

  return <AppearanceContext value={{ mode, choose }}>{children}</AppearanceContext>;
}

export function useAppearance() {
  return useContext(AppearanceContext);
}

export function useAppScheme() {
  const { mode } = useAppearance();
  const system = useColorScheme();
  return mode === "system" ? system : mode;
}
