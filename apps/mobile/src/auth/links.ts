import { parseShareLanding, SHARE_LANDING_PREFIX, shareTargetAppPath } from "@padelaso/domain/share-links";

const uuid =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
// An invite may carry a personal invite's token (`?p=`, MAR-309), and nothing else.
// A scheduled match's link has the group's code and the match (MAR-798); its
// notification, only the match (MAR-818).
const destination = new RegExp(`^/(matches/${uuid}|scheduled/${uuid}|partido/[A-Za-z0-9_-]{4,64}/${uuid}|join/[A-Za-z0-9_-]{4,64}(\\?p=[0-9a-f]{32})?)$`);
// The group's competition screens: season, «Nivel Elo», a player and the Hall of Fame.
const groupScreen = new RegExp(`^/groups/${uuid}(/elo|/hall-of-fame|/players/${uuid})?$`);
// Only the group screen takes a query: `temporada` opens that season («2026-Q1»).
const groupSeason = new RegExp(`^/groups/${uuid}\\?temporada=\\d{4}-Q[1-4]$`);

/** The path when it's a destination a link may open, or null. */
export function pendingPath(path: string): string | null {
  return destination.test(path) || groupScreen.test(path) || groupSeason.test(path) ? path : null;
}

const matchScreen = new RegExp(`^/matches/${uuid}$`);

/**
 * Group and match destinations open over the account screen, so back and the
 * Home tab return there; an invite takes its place and keeps its screen's own
 * way out («Ahora no», «Ir a Padelaso»).
 */
export function opensOverHome(path: string): boolean {
  return groupScreen.test(path) || groupSeason.test(path) || matchScreen.test(path);
}

/** The route of a screen a link opens, marked so the next link can remove it from the history. */
export function linkedHref(path: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}linked=1`;
}

/**
 * The history without the screens earlier links opened, nor the account
 * screens left one on top of another (MAR-617). Screens the user opened stay,
 * over the account screen: a form may hold changes that aren't saved yet, and
 * goes back once they are.
 */
export function withoutLinkedScreens<Route extends { name: string; params?: object }>(routes: readonly Route[]): Route[] {
  return routes
    .filter((route) => !(route.params && "linked" in route.params))
    .filter((route, index, kept) => !(route.name === "index" && kept[index + 1]?.name === "index"));
}

/**
 * Whether the router should leave this incoming URL to the account screen
 * instead of routing it itself: every destination the auth controller keeps
 * (pendingPath), and any other group link on the app's scheme or link on the
 * web origin. The account screen opens the kept ones once auth is ready, so
 * they always open over it, and an invalid group or web link can't reach a
 * screen.
 */
function opensFromAccount(raw: string, scheme: string, webOrigin: string | null): boolean {
  try {
    const url = new URL(raw);
    if (webOrigin && url.origin === webOrigin) return true;
    if (url.protocol !== `${scheme}:`) return false;
    if (parseIncomingLink(raw, scheme).kind === "destination") return true;
    // The router resolves the host and path together (`scheme://groups/…`) and
    // also hostless forms (`scheme:/groups/…`, `scheme:///groups/…`), so judge
    // the first segment of the path it will route.
    const route = `${url.hostname}/${url.pathname}`.split("/").filter(Boolean)[0] ?? "";
    return decodeURIComponent(route).toLowerCase() === "groups";
  } catch {
    return false;
  }
}

/**
 * Where the router goes for an incoming URL. Signed out, every link but the
 * sign-in callback goes to the sign-in screen: the other screens are closed, and
 * the router would show one empty on the way there (MAR-636). The auth
 * controller keeps a valid link either way.
 */
export function linkRoute(raw: string, scheme: string, webOrigin: string | null, signedOut: boolean): string {
  if (signedOut && parseIncomingLink(raw, scheme).kind !== "callback") return "/sign-in";
  return opensFromAccount(raw, scheme, webOrigin) ? "/" : raw;
}

/**
 * The app path for a web link the app opens on `origin`: the link «Compartir
 * resumen» shares (`/temporada?grupo=…&temporada=…`), the links shared with
 * image cards (`/compartido/<kind>?grupo=…&…`), group invites
 * (`/join/CODE`, optionally `?p=TOKEN`) and scheduled matches
 * (`/partido/CODE/MATCH`). Null for any other URL.
 */
export function appPathForWebLink(raw: string, origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(raw);
    if (url.origin !== origin || url.username || url.password || url.hash) return null;
    const params = [...url.searchParams.keys()];
    if (url.pathname.startsWith("/join/")) {
      if (params.some((name) => name !== "p")) return null;
      const tokens = url.searchParams.getAll("p");
      if (tokens.length > 1) return null;
      // Tokens are lowercase hex; a link typed or forwarded in capitals still works.
      return pendingPath(tokens[0] === undefined ? url.pathname : `${url.pathname}?p=${tokens[0].toLowerCase()}`);
    }
    if (url.pathname.startsWith("/partido/")) return params.length ? null : pendingPath(url.pathname);
    if (url.pathname.startsWith(SHARE_LANDING_PREFIX)) {
      const target = parseShareLanding(url.pathname.slice(SHARE_LANDING_PREFIX.length), url.searchParams);
      return target ? pendingPath(shareTargetAppPath(target)) : null;
    }
    if (url.pathname !== "/temporada") return null;
    const group = url.searchParams.get("grupo");
    const season = url.searchParams.get("temporada");
    if (params.length !== 2 || !group || !season) return null;
    return pendingPath(`/groups/${group}?temporada=${season}`);
  } catch {
    return null;
  }
}

export type IncomingLink =
  | { kind: "callback"; code: string | null; failed: boolean }
  | { kind: "destination"; path: string }
  | { kind: "ignore" };

export function parseIncomingLink(raw: string, scheme: string, webOrigin: string | null = null): IncomingLink {
  const web = appPathForWebLink(raw, webOrigin);
  if (web) return { kind: "destination", path: web };
  try {
    const url = new URL(raw);
    if (
      url.protocol !== `${scheme}:` ||
      url.username ||
      url.password ||
      url.port
    )
      return { kind: "ignore" };
    const path = `/${url.hostname}${url.pathname}`;
    if (path === "/auth/callback") {
      const codes = url.searchParams.getAll("code");
      const code =
        codes.length === 1 && codes[0] && codes[0].length <= 4096
          ? codes[0]
          : null;
      return {
        kind: "callback",
        code,
        failed: !!url.hash || url.searchParams.has("error") || !code,
      };
    }
    const safe = !url.hash && pendingPath(`${path}${url.search}`);
    return safe ? { kind: "destination", path: safe } : { kind: "ignore" };
  } catch {
    return { kind: "ignore" };
  }
}
