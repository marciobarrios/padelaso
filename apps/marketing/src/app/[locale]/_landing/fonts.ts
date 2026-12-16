import localFont from "next/font/local";

/** The landing's display face: variable weight and width, set tight. */
export const bricolage = localFont({
  src: "../../../fonts/bricolage-grotesque.woff2",
  variable: "--font-bricolage",
  weight: "300 800",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "75% 100%" }],
});

/** Kickers, scores and the small print on the cards. */
export const jetbrainsMono = localFont({
  src: "../../../fonts/jetbrains-mono.woff2",
  variable: "--font-jetbrains-mono",
  weight: "400 600",
  display: "swap",
});
