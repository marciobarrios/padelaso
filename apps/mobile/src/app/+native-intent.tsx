import { appPathForWebLink } from "../auth/links";
import { webOrigin } from "../config/settings";

/**
 * A shared season link (`https://app.padelaso.com/stats?grupo=…&temporada=…`)
 * opens that season's screen. Any other web link that reaches the app (Android
 * claims every /stats link) opens the start screen; other URLs route as usual.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const season = appPathForWebLink(path, webOrigin);
  if (season) return season;
  return webOrigin && path.startsWith(`${webOrigin}/`) ? "/" : path;
}
