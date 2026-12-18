import { useAppScheme } from "./appearance";

export const theme = {
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  /** Cards and boxes; `control` is for buttons and fields, as on the web. */
  radius: 18,
  control: 14,
  font: { body: "BricolageBody", semibold: "BricolageSemibold", bold: "BricolageBold", heading: "BricolageDisplay", mono: "JetBrainsMono" },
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
  dangerTint: "rgba(190, 23, 78, 0.1)",
  court: "#2f57f5",
  /** Court blue as text: dark mode needs its lighter blue, as on the web. */
  courtText: "#2f57f5",
  tint: "#e5eaff",
  podium: "#fff5c3",
  /** Small neutral pills, the web's secondary badge. */
  badge: "#ddf4ff",
  /** A player card's most repeated event. */
  stamp: "#fff6c2",
  won: "#c9f5e2",
  onWon: "#14163a",
  onWonMuted: "rgba(20, 22, 58, 0.7)",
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
  dangerTint: "rgba(255, 140, 176, 0.2)",
  courtText: "#b4c2ff",
  tint: "#4b54c4",
  podium: "#4b54c4",
  badge: "#343b95",
  stamp: "#4b54c4",
  won: "#1d5c56",
  onWon: "#c9f5e2",
  onWonMuted: "#8fdcc0",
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
