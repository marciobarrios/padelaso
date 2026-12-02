import type { Match } from "@padelaso/domain/types";

/**
 * The match to show once «Finalizar partido» succeeded. Another scorer may have
 * recorded a set while this screen was open, and the ratings replay used the
 * server's final score, so the match is read again. If that read fails, the
 * screen keeps the score it had, now marked finished.
 */
export async function settleFinishedMatch(
  match: Match,
  finishedAt: string,
  read: (matchId: string) => Promise<Match | null>,
): Promise<Match> {
  try {
    const fresh = await read(match.id);
    if (fresh) return { ...fresh, finishedAt: fresh.finishedAt ?? finishedAt };
  } catch {
    // Keep what the screen had.
  }
  return { ...match, finishedAt };
}
