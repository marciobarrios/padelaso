import { EVENT_CONFIGS } from "@padelaso/domain/events";
import type { MatchEventType } from "@padelaso/domain/types";

const tiles = ["bg-[#c9f5e2]", "bg-sun", "bg-[#ffd0e6]", "bg-[#b9c8ff]"];

/** Cape's tile colours, steady per event type so the same moment looks the same in the grid and the list. */
export function eventTile(type: MatchEventType) {
  const index = EVENT_CONFIGS.findIndex((config) => config.type === type);
  return tiles[Math.max(index, 0) % tiles.length];
}
