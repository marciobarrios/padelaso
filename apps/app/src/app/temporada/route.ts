import { redirect } from "next/navigation";
import { isUuid } from "@padelaso/data/queries";
import { parseSeasonParam } from "@padelaso/domain/season-recap";
import { shareLandingPath } from "@padelaso/domain/share-links";

/**
 * The link «Compartir resumen» and the season's image cards share
 * (seasonSharePath). Phones with the app open it there; in a browser it goes
 * through the shared-link landing (link preview for chat apps, sign-in for
 * visitors) to the season's recap. Any other query lands on the stats page,
 * never off this site.
 */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const group = params.get("grupo");
  const season = parseSeasonParam(params.get("temporada"));
  redirect(group && isUuid(group) && season ? shareLandingPath({ kind: "season", groupId: group, season }) : "/stats");
}
