// Pure, so node tests can run it (tests/live-match.test.mjs).

/** The match the user chose to score live on this phone (MAR-453). */
export type LiveMatch = Readonly<{ matchId: string; groupId: string }>;

/**
 * Who a scoring command is from and which match it is for. Phone scoring
 * (MAR-51) and Watch setup (MAR-52) take one with `scoringTarget` when the user
 * acts and keep it with the command: a command already made never follows the
 * live match to another match or account.
 */
export type ScoringTarget = Readonly<{ userId: string; matchId: string; groupId: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The stored choice, or null for none or anything unreadable. */
export function parseLiveMatch(raw: string | null): LiveMatch | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { matchId, groupId } = value as Record<string, unknown>;
  if (typeof matchId !== "string" || typeof groupId !== "string") return null;
  if (!UUID.test(matchId) || !UUID.test(groupId)) return null;
  return { matchId, groupId };
}

export function serializeLiveMatch(live: LiveMatch): string {
  return JSON.stringify({ matchId: live.matchId, groupId: live.groupId });
}

/** A frozen copy: changing the live match later doesn't change it. */
export function scoringTarget(userId: string, live: LiveMatch): ScoringTarget {
  return Object.freeze({ userId, matchId: live.matchId, groupId: live.groupId });
}

/** Whether a command made earlier is still for this user's current live match. */
export function isForLiveMatch(target: ScoringTarget, userId: string, live: LiveMatch | null): boolean {
  return !!live && target.userId === userId && target.matchId === live.matchId;
}
