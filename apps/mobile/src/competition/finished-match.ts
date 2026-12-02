import type { Match } from "@padelaso/domain/types";

/**
 * The match to show once «Finalizar partido» succeeded. Another scorer may have
 * recorded a set while this screen was open, and the ratings replay used the
 * server's final score, so the match is read again. If that read fails, the
 * screen keeps the score it had, marked finished, and `current` is false so it
 * can say the score may be out of date and offer to read it again.
 */
export async function settleFinishedMatch(
  match: Match,
  finishedAt: string,
  read: (matchId: string) => Promise<Match | null>,
): Promise<{ match: Match; current: boolean }> {
  try {
    const fresh = await read(match.id);
    if (fresh) return { match: { ...fresh, finishedAt: fresh.finishedAt ?? finishedAt }, current: true };
  } catch {
    // Keep what the screen had.
  }
  return { match: { ...match, finishedAt }, current: false };
}
