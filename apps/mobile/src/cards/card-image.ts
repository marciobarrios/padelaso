import { cardImagePath, type CardImageRequest } from "@padelaso/data/cards";
import type { Locale } from "@padelaso/i18n";

/**
 * Where a card's PNG lives on the web app, and the headers that fetch it as
 * the signed-in person (MAR-476): their access token, never in the URL, and
 * the app's language, used when they haven't chosen one in their account.
 * Works as an `<Image source>` and for a file download. The web app answers
 * 401 for an expired session and 404 for a group they aren't in.
 */
export function cardImageSource(
  serverOrigin: string,
  accessToken: string,
  locale: Locale,
  card: CardImageRequest,
): { uri: string; headers: Record<string, string> } {
  return {
    uri: `${serverOrigin}${cardImagePath(card)}`,
    headers: { authorization: `Bearer ${accessToken}`, "accept-language": locale },
  };
}
