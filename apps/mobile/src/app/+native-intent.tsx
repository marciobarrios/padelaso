import { appPathForWebLink } from "../auth/links";
import { webOrigin } from "../config/settings";

/**
 * A shared season link (`https://app.padelaso.com/stats?grupo=…&temporada=…`)
 * opens that season's screen. Every other URL routes as usual.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return appPathForWebLink(path, webOrigin) ?? path;
}
