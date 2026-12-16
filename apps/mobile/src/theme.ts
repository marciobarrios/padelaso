import { useAppScheme } from "./appearance";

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
  /** The 3px rule under the blue header: dark mode only, where it parts the header from the page. */
  headerRule: 0,
};
const dark = {
  ...light,
  background: "#262c6c",
  surface: "#3d45ad",
  border: "#555ec8",
  line: "#05061a",
  text: "#eef0ff",
  muted: "#c6cbf2",
  accent: "#b4c2ff",
  onAccent: "#14163a",
  danger: "#ff8cb0",
  tint: "#4b54c4",
  podium: "#4b54c4",
  shadow: "4px 4px 0 #05061a",
  headerRule: 3,
};

export function useColors() {
  return useAppScheme() === "dark" ? dark : light;
}

/** Build both sheets once. Switching appearance preserves navigation and form state. */
export function themedStyles<T>(create: (color: typeof light) => T) {
  const sheets = { light: create(light), dark: create(dark) };
  return function useStyles() {
    return useAppScheme() === "dark" ? sheets.dark : sheets.light;
  };
}
