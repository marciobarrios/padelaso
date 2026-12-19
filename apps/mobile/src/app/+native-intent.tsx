import { linkRoute } from "../auth/links";
import { isSignedOut } from "../auth/provider";
import { appSchemes } from "../config/public-settings";
import { settings, webOrigin } from "../config/settings";

const scheme = appSchemes[settings.status === "invalid" ? "development" : settings.environment];

/**
 * Match, invite and group links, and shared web links
 * (`https://app.padelaso.com/temporada?…`), open the account screen. The auth controller gets the same URL, keeps it
 * when it's valid, and the account screen opens it once auth is ready (see
 * opensFromAccount). While signed out, links open the sign-in screen instead
 * (see linkRoute). Every other URL routes as usual.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return linkRoute(path, scheme, webOrigin, isSignedOut());
}
