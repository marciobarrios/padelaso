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

/** «¿Quién eres?»: where a new member lands right after joining a group (MAR-307). */
export function whoAreYouPath(groupId: string) {
  return `/groups/${groupId}/who-are-you`;
}
