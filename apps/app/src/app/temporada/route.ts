import { redirect } from "next/navigation";
import { isUuid } from "@padelaso/data/queries";
import { parseSeasonParam, seasonLinkPath } from "@padelaso/domain/season-recap";

/**
 * The link «Compartir resumen» shares (seasonSharePath). Phones with the app
 * open it there; in a browser it lands on the season's recap. Any other
 * query lands on the stats page, never off this site.
 */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const group = params.get("grupo");
  const season = parseSeasonParam(params.get("temporada"));
  redirect(group && isUuid(group) && season ? seasonLinkPath(group, season) : "/stats");
}
