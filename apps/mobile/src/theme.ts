import { useColorScheme } from "react-native";

export const theme = {
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  radius: 16,
  font: { body: "BricolageBody", bold: "BricolageBold", heading: "BricolageDisplay", mono: "JetBrainsMono" },
} as const;

const light = {
  background: "#fffdf7",
  surface: "#ffffff",
  border: "#d9dbec",
  line: "#14163a",
  text: "#14163a",
  muted: "#4a4e78",
  accent: "#284be1",
  onAccent: "#ffffff",
  danger: "#be174e",
  court: "#2f57f5",
  tint: "#e5eaff",
  podium: "#fff5c3",
  ink: "#14163a",
  sun: "#ffe14d",
  pink: "#ff6fb5",
  shadow: "4px 4px 0 #14163a",
};
const dark = {
  ...light,
  background: "#121433",
  surface: "#1e2250",
  border: "#30356b",
  line: "#c3cbff",
  text: "#eef0ff",
  muted: "#a6acd8",
  accent: "#a9bbff",
  onAccent: "#14163a",
  danger: "#ff8cb0",
  court: "#1f3fd0",
  tint: "#273675",
  podium: "#393451",
  shadow: "none",
};

export function useColors() {
  return useColorScheme() === "dark" ? dark : light;
}

/** Build both sheets once. Switching system appearance preserves navigation and form state. */
export function themedStyles<T>(create: (color: typeof light) => T) {
  const sheets = { light: create(light), dark: create(dark) };
  return function useStyles() {
    return useColorScheme() === "dark" ? sheets.dark : sheets.light;
  };
}
