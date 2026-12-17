/**
 * Each team's colour, the same in the new-match steps and the live scorer:
 * Equipo 1 is court blue, Equipo 2 pink. Always filled with an ink outline,
 * never as text colour: pink text is unreadable on white, and court blue on
 * dark mode's indigo cards.
 */
export const teamTint = {
  1: "bg-court text-white",
  2: "bg-pink text-ink",
} as const;
