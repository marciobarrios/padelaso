// The image cards' public contract (MAR-475): which sizes exist and where a
// card's PNG lives. The web app renders them (`apps/app/src/cards`), the web
// and the native app download them. See `apps/app/src/cards/README.md`.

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
