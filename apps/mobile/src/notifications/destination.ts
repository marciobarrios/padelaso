import { pendingPath } from "../auth/links.ts";

// Pure, so node tests can run it (tests/notifications.test.mjs).

/**
 * The screen a tapped notification opens, from the data the server sends with
 * it (apps/app/src/lib/notifications.ts), or null if that isn't valid. A kind
 * this build doesn't know yet opens its group.
 */
export function notificationPath(data: unknown): string | null {
  const { kind, groupId, subjectId, season } = (data ?? {}) as Record<string, unknown>;
  if (typeof kind !== "string") return null;
  if (kind === "match_recorded" || kind === "voting_open") return pendingPath(`/matches/${subjectId}`);
  if (kind.startsWith("scheduled_match_")) return pendingPath(`/scheduled/${subjectId}`);
  // By then the group's current season may already be the next one.
  const inSeason = kind.startsWith("season_") && pendingPath(`/groups/${groupId}?temporada=${season}`);
  return inSeason || pendingPath(`/groups/${groupId}`);
}
