import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export {
  applyScoreDelta,
  buildPlayerMap,
  getSetWins,
} from "@padelaso/domain/matches";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * «¿Quién eres?»: where a new member lands right after joining a group (MAR-307).
 * With `scheduledMatchId`, picking a player also signs them up for that match.
 */
export function whoAreYouPath(groupId: string, scheduledMatchId?: string) {
  const path = `/groups/${groupId}/who-are-you`;
  return scheduledMatchId ? `${path}?match=${encodeURIComponent(scheduledMatchId)}` : path;
}

/** How many recent matches Home shows; the server sends only their events with the page. */
export const HOME_MATCHES = 10;

/** Home, scrolled to a scheduled match's card (MAR-798). */
export function homeMatchPath(scheduledMatchId: string) {
  return `/#${scheduledMatchAnchor(scheduledMatchId)}`;
}

export const scheduledMatchAnchor = (scheduledMatchId: string) => `partido-${scheduledMatchId}`;

/** The match form for a scheduled match's result (MAR-797). */
export function recordResultPath(scheduledMatchId: string) {
  return `/matches/new?scheduled=${encodeURIComponent(scheduledMatchId)}`;
}
