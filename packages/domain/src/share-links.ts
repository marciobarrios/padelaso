// The link that goes with a shared image card (MAR-481): what it points at,
// the URL people get, and where it opens on the web and in the native app.
// The URL carries only ids: opening what it points at needs a signed-in
// member of the group (RLS), so it reveals no names or results.

// No imports: the native app's tests load this file with Node's type
// stripping, which can't resolve extensionless imports. The season paths
// match seasonSharePath and seasonLinkPath in season-recap.ts.

export type ShareTarget =
  | { kind: "match"; groupId: string; matchId: string }
  | { kind: "player"; groupId: string; playerId: string }
  | { kind: "season"; groupId: string; season: string }
  /** The group's yearly Wrapped (MAR-497), opened as a story on the web. */
  | { kind: "wrapped"; groupId: string; year: number };

export type ShareTargetKind = ShareTarget["kind"];

/** The emoji that stands for each kind in its link preview and landing page. */
export const SHARE_KIND_EMOJI: Record<ShareTargetKind, string> = { match: "🎾", player: "🃏", season: "🏆", wrapped: "🎁" };

/** The segment of the landing page, `/compartido/<segment>`, and its id parameter. */
const SEGMENTS = {
  match: { segment: "partido", param: "partido" },
  player: { segment: "jugador", param: "jugador" },
  season: { segment: "temporada", param: "temporada" },
  wrapped: { segment: "wrapped", param: "anio" },
} as const satisfies Record<ShareTargetKind, { segment: string; param: string }>;

const SEASON = /^\d{4}-Q[1-4]$/;
const YEAR = /^20\d\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The prefix of every landing page; Universal Links and App Links claim it. */
export const SHARE_LANDING_PREFIX = "/compartido/";

/**
 * The URL path people get with a shared card. A season keeps the link
 * «Compartir resumen» already shares (`/temporada?…`), which installed apps
 * already open; the others land on `/compartido/<segment>?grupo=…&<param>=…`.
 */
export function shareLinkPath(target: ShareTarget): string {
  if (target.kind === "season") return `/temporada?${new URLSearchParams({ grupo: target.groupId, temporada: target.season })}`;
  return shareLandingPath(target);
}

/**
 * Where a Wrapped link lands: outside `/compartido/`, which installed apps
 * claim, because the Wrapped story is web-only for now (native: 2027).
 */
export const WRAPPED_LANDING_PATH = "/wrapped/compartido";

/** The landing page for a target: public, with a preview that shows no group data. */
export function shareLandingPath(target: ShareTarget): string {
  const { segment, param } = SEGMENTS[target.kind];
  if (target.kind === "wrapped") return `${WRAPPED_LANDING_PATH}?${new URLSearchParams({ grupo: target.groupId, [param]: targetId(target) })}`;
  return `${SHARE_LANDING_PREFIX}${segment}?${new URLSearchParams({ grupo: target.groupId, [param]: targetId(target) })}`;
}

/** The kind a landing page's segment stands for, or null. */
export function shareKindForSegment(segment: string): ShareTargetKind | null {
  const entry = Object.entries(SEGMENTS).find(([, value]) => value.segment === segment);
  return entry ? (entry[0] as ShareTargetKind) : null;
}

/**
 * The target of a landing page from its segment and query, or null when
 * anything is missing, malformed or extra.
 */
export function parseShareLanding(segment: string, query: URLSearchParams): ShareTarget | null {
  const kind = shareKindForSegment(segment);
  if (!kind) return null;
  const { param } = SEGMENTS[kind];
  const names: string[] = [];
  query.forEach((_, name) => names.push(name));
  if (names.length !== 2 || !names.includes("grupo") || !names.includes(param)) return null;
  const groupId = query.get("grupo") ?? "";
  const id = query.get(param) ?? "";
  if (!UUID.test(groupId)) return null;
  if (kind === "season") {
    return SEASON.test(id) ? { kind, groupId: groupId.toLowerCase(), season: id } : null;
  }
  if (kind === "wrapped") {
    return YEAR.test(id) ? { kind, groupId: groupId.toLowerCase(), year: Number(id) } : null;
  }
  if (!UUID.test(id)) return null;
  return kind === "match"
    ? { kind, groupId: groupId.toLowerCase(), matchId: id.toLowerCase() }
    : { kind, groupId: groupId.toLowerCase(), playerId: id.toLowerCase() };
}

/** Where a target opens on the web app. */
export function shareTargetWebPath(target: ShareTarget): string {
  switch (target.kind) {
    case "match":
      return `/matches/${target.matchId}`;
    case "player":
      return `/players/${target.playerId}`;
    case "season":
      return `/stats?${new URLSearchParams({ grupo: target.groupId, temporada: target.season })}`;
    case "wrapped":
      return `/wrapped?${new URLSearchParams({ anio: String(target.year) })}`;
  }
}

/** Where a target opens in the native app (an expo-router path). */
export function shareTargetAppPath(target: ShareTarget): string {
  switch (target.kind) {
    case "match":
      return `/matches/${target.matchId}`;
    case "player":
      return `/groups/${target.groupId}/players/${target.playerId}`;
    case "season":
      return `/groups/${target.groupId}?temporada=${target.season}`;
    case "wrapped":
      // Not reached: Wrapped links aren't under `/compartido/`. The native app has no story yet.
      return `/groups/${target.groupId}`;
  }
}

function targetId(target: ShareTarget): string {
  switch (target.kind) {
    case "match":
      return target.matchId;
    case "player":
      return target.playerId;
    case "season":
      return target.season;
    case "wrapped":
      return String(target.year);
  }
}
