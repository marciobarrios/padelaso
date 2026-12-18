// The image cards' public contract (MAR-475): which sizes exist and where a
// card's PNG lives. The web app renders them (`apps/app/src/cards`), the web
// and the native app download them. See `apps/app/src/cards/README.md`.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Match } from "@padelaso/domain/types";

/** The PNG sizes, in pixels. */
export const CARD_FORMATS = {
  /** 9:16, for WhatsApp status and stories. */
  story: { width: 1080, height: 1920 },
  /** 1:1, for the chat. */
  square: { width: 1080, height: 1080 },
  /** 1.91:1, only for link previews. */
  og: { width: 1200, height: 630 },
} as const;

export type CardFormat = keyof typeof CARD_FORMATS;

export const cardFormats = Object.keys(CARD_FORMATS) as CardFormat[];

export interface CardImageRequest {
  /** The card's route name, as in `/api/cards/<card>`: `sample`, … */
  card: string;
  groupId: string;
  format: CardFormat;
  /** The card's own query parameters, such as the match or the season. */
  params?: Record<string, string>;
}

/** The card's path on the web app, e.g. `/api/cards/sample?group=…&format=story`. */
export function cardImagePath({ card, groupId, format, params = {} }: CardImageRequest): string {
  if (!/^[a-z][a-z0-9-]*$/.test(card)) throw new Error(`Invalid card name: ${card}`);
  const query = Object.entries({ ...params, group: groupId, format })
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
  return `/api/cards/${card}?${query}`;
}

/** Changes when the match itself is corrected, so a match card already downloaded is out of date. */
export const matchCardVersion = (match: Pick<Match, "date" | "courtNumber" | "team1" | "team2" | "sets">) =>
  JSON.stringify([new Date(match.date).getTime(), match.courtNumber ?? null, match.team1, match.team2, match.sets.map((set) => [set.team1Score, set.team2Score])]);

/** The sizes people pick when sharing (MAR-481); `og` is only for link previews. */
export const SHARE_FORMATS = ["story", "square"] as const satisfies readonly CardFormat[];

export type ShareFormat = (typeof SHARE_FORMATS)[number];

export interface CardShareEvent {
  groupId: string;
  /** The card's route name. */
  card: string;
  format: ShareFormat;
  /** Sent to the share sheet, saved as a file, or only its link copied. */
  action: "share" | "save" | "copy_link";
  platform: "web" | "ios" | "android";
}

/**
 * Counts a share for usage analytics (MAR-481): no user and nothing the card
 * shows, only the group, card, size, action and platform. Members can only
 * insert, never read. Never throws: a lost count must not spoil the share.
 */
export async function recordCardShare(client: SupabaseClient, event: CardShareEvent): Promise<void> {
  try {
    await client.from("card_shares").insert({
      group_id: event.groupId,
      card: event.card,
      format: event.format,
      action: event.action,
      platform: event.platform,
    });
  } catch {
    // Analytics only.
  }
}
