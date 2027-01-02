import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { calculatePlayerStats } from "@padelaso/domain/stats";
import { mapMatch } from "@padelaso/data/mappers";
import { GET as metadata } from "@/app/.well-known/oauth-protected-resource/[[...resource]]/route";
import { OPTIONS, POST } from "@/app/api/mcp/route";

const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));
const { captureAnalytics } = vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "synthetic-project-token");
  return { captureAnalytics: vi.fn() };
});
vi.mock("@posthog/mcp", async (importOriginal) => {
  const sdk = await importOriginal<typeof import("@posthog/mcp")>();
  // Keep the installed SDK instrumentation and intercept only its outbound client.
  return {
    ...sdk,
    PostHog: class extends sdk.PostHog {
      override capture: InstanceType<typeof sdk.PostHog>["capture"] = captureAnalytics;
      override async flush() {}
    },
  };
});
vi.mock("@sentry/nextjs", () => ({ captureException, withScope: (fn: (scope: unknown) => void) =>
  fn({ clear() {}, addEventProcessor() {} }) }));

const SUPABASE = "https://project.supabase.co";
const ISSUER = `${SUPABASE}/auth/v1`;
const ORIGIN = "https://padelaso.test";
const CLIENT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const [ANA, PABLO, LUCIA, MARTA, GONE] = [
  "44444444-4444-4444-8444-444444444441",
  "44444444-4444-4444-8444-444444444442",
  "44444444-4444-4444-8444-444444444443",
  "44444444-4444-4444-8444-444444444444",
  "44444444-4444-4444-8444-444444444445",
];

let signingKey: CryptoKey;
let foreignKey: CryptoKey;
let jwk: JsonWebKey;

const base64url = (bytes: Uint8Array | string) =>
  Buffer.from(bytes).toString("base64url");

async function sign(claims: Record<string, unknown>, key = signingKey) {
  const header = base64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "test-key" }));
  const body = base64url(JSON.stringify(claims));
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${base64url(new Uint8Array(signature))}`;
}

function claims(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: ISSUER, sub: USER_ID, aud: "authenticated", role: "authenticated",
    iat: now, exp: now + 3600, client_id: CLIENT_ID, session_id: "session", ...overrides,
  };
}

const groupRow = { id: GROUP_ID, name: "Los del jueves", emoji: "🎾" };
const players = [
  { id: ANA, name: "Ana", emoji: "🦊", user_id: USER_ID },
  { id: PABLO, name: "Pablo", emoji: "🐻", user_id: null },
  { id: LUCIA, name: "Lucía", emoji: "🦄", user_id: null },
  { id: MARTA, name: "Marta", emoji: "🐯", user_id: null },
];
const match = (id: string, date: string, team1: string[], team2: string[], sets: [number, number][]) => ({
  id, date, created_at: date, court_number: 2, group_id: GROUP_ID, created_by: USER_ID, team1, team2,
  sets: sets.map(([team1Score, team2Score]) => ({ team1Score, team2Score })),
});
const matches = [
  match("m3", "2026-11-10T19:00:00Z", [ANA, PABLO], [LUCIA, MARTA], [[6, 4], [6, 3]]),
  match("m2", "2026-11-03T19:00:00Z", [ANA, LUCIA], [PABLO, GONE], [[3, 6], [4, 6]]),
  match("m1", "2026-10-27T19:00:00Z", [ANA, PABLO], [LUCIA, MARTA], [[6, 2], [2, 6], [7, 5]]),
];

type Route = (url: URL, init: RequestInit | undefined) => Response | undefined;
let database: ReturnType<typeof vi.fn<typeof fetch>>;

const MATCH_ID = "77777777-7777-4777-8777-777777777777";
type CreateRequest = { team1: string[]; team2: string[]; sets: unknown[]; events: { playerId: string; type: string }[] };
/** What create_match answers; tests replace it to simulate other outcomes. */
let createMatchAnswer: (request: CreateRequest) => unknown;
const savedAs = (status: string, minutesAgo = 0) => (request: CreateRequest) => ({
  status,
  match: {
    id: MATCH_ID, groupId: GROUP_ID, date: "2026-11-14T18:00:00.000Z",
    createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(), courtNumber: null,
    team1: request.team1, team2: request.team2, sets: request.sets,
  },
  events: request.events.map((e, i) => ({ id: `88888888-8888-4888-8888-88888888888${i}`, ...e })),
});

/** What get_match_detail answers; tests replace it to simulate other outcomes. */
let matchDetailAnswer: (request: { p_group_id: string; p_match_id: string }) => unknown;
const EVENT_IDS = ["99999999-9999-4999-8999-999999999991", "99999999-9999-4999-8999-999999999992"];
const foundMatch = () => ({
  status: "found",
  match: {
    id: MATCH_ID, groupId: GROUP_ID, date: "2026-11-16T19:00:00.000Z", createdAt: "2026-11-16T21:00:00.000Z",
    courtNumber: 4, team1: [ANA, PABLO], team2: [LUCIA, GONE],
    sets: [{ team1Score: 6, team2Score: 3 }, { team1Score: 4, team2Score: 6 }, { team1Score: 7, team2Score: 5 }],
  },
  events: [
    { id: EVENT_IDS[0], playerId: ANA, type: "ace" },
    { id: EVENT_IDS[1], playerId: GONE, type: "old_event" },
  ],
  version: 12,
});

type AddRequest = { groupId: string; matchId: string; events: { playerId: string; type: string }[]; idempotencyKey: string };
/** What add_match_events answers; tests replace it to simulate other outcomes. */
let addEventsAnswer: (request: AddRequest) => unknown;
const ADDED_IDS = ["99999999-9999-4999-8999-999999999993", "99999999-9999-4999-8999-999999999994"];
const addedAs = (status: string) => (request: AddRequest) => {
  const before = foundMatch();
  const added = request.events.map((e, i) => ({ id: ADDED_IDS[i], ...e }));
  return { ...before, status, events: [...before.events, ...added], version: 14, addedEventIds: added.map((e) => e.id) };
};

type RemoveRequest = { groupId: string; matchId: string; eventId: string; expectedVersion: number };
/** What remove_match_event answers; tests replace it to simulate other outcomes. */
let removeEventAnswer: (request: RemoveRequest) => unknown;
const removedAs = (status: string) => (request: RemoveRequest) => {
  const before = foundMatch();
  const removed = before.events.find((e) => e.id === request.eventId)!;
  return { ...before, status, events: before.events.filter((e) => e !== removed), version: 13, removedEvent: removed };
};

type UpdateRequest = { groupId: string; matchId: string; expectedVersion: number; patch: Record<string, unknown>; idempotencyKey: string };
/** What update_match answers; tests replace it to simulate other outcomes. */
let updateMatchAnswer: (request: UpdateRequest) => unknown;
const updatedAs = (status: string, changed: string[]) => (request: UpdateRequest) => {
  const before = foundMatch();
  const { courtNumber, ...rest } = request.patch;
  return {
    ...before, status, changed, version: 13,
    match: { ...before.match, ...rest, ...(courtNumber === undefined ? {} : { courtNumber }) },
  };
};

/** What get_group_event_stats answers; tests replace it to simulate other outcomes. */
let eventStatsAnswer: (request: { p_group_id: string }) => unknown;
const groupEventStats = () => ({
  status: "found",
  events: [
    { matchId: "m1", playerId: ANA, type: "vibora" },
    { matchId: "m1", playerId: ANA, type: "vibora" },
    { matchId: "m2", playerId: GONE, type: "ace" },
    { matchId: "m3", playerId: ANA, type: "vibora" },
    { matchId: "m3", playerId: PABLO, type: "vibora" },
    { matchId: "m3", playerId: LUCIA, type: "globo" },
  ],
  votes: [
    { matchId: "m1", voteType: "mvp", votedForPlayerId: ANA },
    { matchId: "m2", voteType: "jugada_del_partido", votedForPlayerId: LUCIA },
    { matchId: "m3", voteType: "mvp", votedForPlayerId: PABLO },
    { matchId: "m3", voteType: "mvp", votedForPlayerId: ANA },
    { matchId: "m3", voteType: "jugada_del_partido", votedForPlayerId: LUCIA },
  ],
});

/** What get_group_competition answers; tests replace it to simulate other outcomes. */
let competitionAnswer: (request: { p_group_id: string }) => unknown;
const SEASON_IDS = ["55555555-5555-4555-8555-555555555553", "55555555-5555-4555-8555-555555555554"];
const QUARTERS = {
  // Q3 was backfilled after it ended, so it is retroactive.
  3: { id: SEASON_IDS[0], status: "closed", startsOn: "2026-07-01", endsOn: "2026-09-30",
    startsAt: "2026-06-30T22:00:00+00:00", endsAt: "2026-09-30T22:00:00+00:00", closesAt: "2026-10-07T22:00:00+00:00",
    backfilledAt: "2026-11-30T15:00:00+00:00", closedAt: "2026-11-30T15:00:00+00:00" },
  4: { id: SEASON_IDS[1], status: "active", startsOn: "2026-10-01", endsOn: "2026-12-31",
    startsAt: "2026-09-30T22:00:00+00:00", endsAt: "2026-12-31T23:00:00+00:00", closesAt: "2027-01-07T23:00:00+00:00",
    backfilledAt: null, closedAt: null },
};
const quarter = (q: 3 | 4) => ({
  year: 2026, quarter: q, timezone: "Europe/Madrid", ruleVersion: 1, correctedAt: null, ...QUARTERS[q],
});
/** Rated matches, oldest first; team 1 won all but m2. GONE was deleted in Q4. */
const rated = [
  { id: "m0", date: "2026-09-20T19:00:00+00:00", team1: [ANA, GONE], team2: [LUCIA, MARTA], winner: 1 },
  { id: "m1", date: "2026-10-27T19:00:00+00:00", team1: [ANA, PABLO], team2: [LUCIA, MARTA], winner: 1 },
  { id: "m2", date: "2026-11-03T19:00:00+00:00", team1: [ANA, LUCIA], team2: [PABLO, GONE], winner: 2 },
  { id: "m3", date: "2026-11-10T19:00:00+00:00", team1: [ANA, PABLO], team2: [LUCIA, MARTA], winner: 1 },
];
/**
 * Stored rating rows as the RPC sends them: every winner gains 20.4, every loser loses it.
 * Pablo has 10 earlier rated matches, so only he has finished calibration.
 */
function ratingRows() {
  const ratings = new Map<string, { rating: number; matches: number }>();
  return rated.flatMap((m, sequence) => [m.team1, m.team2].flatMap((ids, t) => ids.map((id) => {
    const before = ratings.get(id) ?? { rating: 1500, matches: 0 };
    const won = t + 1 === m.winner;
    const after = { rating: before.rating + (won ? 20.4 : -20.4), matches: before.matches + 1 };
    ratings.set(id, after);
    return {
      match_id: m.id, player_id: id, sequence, team: t + 1, result: won ? "win" : "loss", actual: won ? 1.0 : 0.0,
      played_at: m.date, team_rating: 1500, opponent_rating: 1500, expected: 0.5, k: 64, provisional: true,
      match_number: after.matches + (id === PABLO ? 10 : 0), rating_before: before.rating, rating_after: after.rating,
    };
  }).sort((a, b) => (a.player_id < b.player_id ? -1 : 1))));
}
const standingRow = (q: number, player: string, rank: number, wins: number, losses: number, gamesFor: number, gamesAgainst: number) => ({
  year: 2026, quarter: q, player_id: player, rank, matches: wins + losses, wins, draws: 0, losses,
  points: wins * 3 + losses, games_for: gamesFor, games_against: gamesAgainst,
});
const awardRow = (q: number, player: string, matches: number) => ({
  year: 2026, quarter: q, award: "most_matches", player_id: player, week_start: null, evidence: { matches },
  granted_at: "2026-11-30T15:00:00.123456+00:00",
});
const groupCompetition = (seasonsEnabled = true) => ({
  status: "found",
  seasons: { groupId: GROUP_ID, timezone: "Europe/Madrid", seasonsEnabled, seasons: [quarter(3), quarter(4)] },
  ratingEvents: ratingRows(),
  standings: [
    standingRow(3, ANA, 1, 1, 0, 6, 3), standingRow(3, GONE, 1, 1, 0, 6, 3),
    standingRow(3, LUCIA, 3, 0, 1, 3, 6), standingRow(3, MARTA, 3, 0, 1, 3, 6),
    standingRow(4, PABLO, 1, 3, 0, 39, 27), standingRow(4, ANA, 2, 2, 1, 34, 32),
    standingRow(4, LUCIA, 3, 0, 3, 26, 37), standingRow(4, MARTA, 4, 0, 2, 20, 31),
  ],
  awards: [awardRow(3, ANA, 1), awardRow(3, GONE, 1), awardRow(4, ANA, 3), awardRow(4, LUCIA, 3), awardRow(4, PABLO, 3)],
});

/** The caller's user_preferences rows, as RLS returns them (none: Automático). */
let preferenceRows: object[];

/** Rate limit counters by window, as public.hit_mcp_rate_limit keeps them. */
let rateWindows: Map<string, number>;

function hitRateLimit(init: RequestInit | undefined) {
  const token = new Headers(init?.headers).get("authorization")!.replace(/^Bearer /, "");
  const { sub, client_id } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  const count = (key: string) => {
    const next = (rateWindows.get(key) ?? 0) + 1;
    rateWindows.set(key, next);
    return next;
  };
  return { user_requests: count(`${sub}:`), client_requests: count(`${sub}:${client_id}`), retry_after: 42 };
}

function stubSupabase(overrides: Route = () => undefined) {
  database = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const custom = overrides(url, init);
    if (custom) return custom;
    if (url.pathname === "/auth/v1/.well-known/jwks.json") {
      return Response.json({ keys: [{ ...jwk, kid: "test-key", alg: "ES256", use: "sig" }] });
    }
    const json = (body: unknown, headers: Record<string, string> = {}) =>
      Response.json(body, { headers: { "Content-Range": `0-0/${Array.isArray(body) ? body.length : 1}`, ...headers } });
    if (url.pathname === "/rest/v1/groups") {
      // RLS: only the caller's group is visible, whatever ID is requested.
      const visible = !url.searchParams.has("id") || url.searchParams.get("id") === `eq.${GROUP_ID}`;
      // PostgREST returns only the selected columns.
      const row = url.searchParams.get("select")?.includes("timezone")
        ? { ...groupRow, timezone: "Europe/Madrid", seasons_enabled: true }
        : groupRow;
      return json(visible ? [row] : []);
    }
    if (url.pathname === "/rest/v1/players") return json(players);
    if (url.pathname === "/rest/v1/user_preferences") return json(preferenceRows);
    if (url.pathname === "/rest/v1/rpc/hit_mcp_rate_limit") return Response.json(hitRateLimit(init));
    if (url.pathname === "/rest/v1/rpc/get_match_detail") {
      return Response.json(matchDetailAnswer(JSON.parse(String(init?.body))));
    }
    if (url.pathname === "/rest/v1/rpc/get_group_event_stats") {
      return Response.json(eventStatsAnswer(JSON.parse(String(init?.body))));
    }
    if (url.pathname === "/rest/v1/rpc/get_group_competition") {
      return Response.json(competitionAnswer(JSON.parse(String(init?.body))));
    }
    if (url.pathname === "/rest/v1/rpc/add_match_events") {
      return Response.json(addEventsAnswer(JSON.parse(String(init?.body)).p_request));
    }
    if (url.pathname === "/rest/v1/rpc/remove_match_event") {
      return Response.json(removeEventAnswer(JSON.parse(String(init?.body)).p_request));
    }
    if (url.pathname === "/rest/v1/rpc/update_match") {
      return Response.json(updateMatchAnswer(JSON.parse(String(init?.body)).p_request));
    }
    if (url.pathname === "/rest/v1/rpc/create_match") {
      return Response.json(createMatchAnswer(JSON.parse(String(init?.body)).p_request));
    }
    if (url.pathname === "/rest/v1/matches") {
      return Response.json(matches, { headers: { "Content-Range": `0-${matches.length - 1}/${matches.length}` } });
    }
    return new Response("unexpected", { status: 500 });
  });
  vi.stubGlobal("fetch", database);
}

async function rpc(body: unknown, token?: string, url = `${ORIGIN}/api/mcp`, headers: Record<string, string> = {}) {
  return POST(new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  }));
}

async function payload(response: Response) {
  const text = await response.text();
  if (!response.headers.get("content-type")?.includes("text/event-stream")) return JSON.parse(text);
  const data = text.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6));
  return JSON.parse(data.at(-1)!);
}

async function callTool(name: string, args: Record<string, unknown> = {}, token?: string, headers?: Record<string, string>) {
  const response = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    token ?? await sign(claims()), undefined, headers);
  expect(response.status).toBe(200);
  return (await payload(response)).result;
}

/** Data access by tools; the rate limit counter and the language read are left out. */
function restCalls() {
  return database.mock.calls.filter(([input]) =>
    String(input).includes("/rest/v1/") && !String(input).includes("/rpc/hit_mcp_rate_limit")
    && !String(input).includes("/rest/v1/user_preferences"));
}

function rateLimitCalls() {
  return database.mock.calls.filter(([input]) => String(input).includes("/rpc/hit_mcp_rate_limit"));
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  signingKey = pair.privateKey;
  jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  foreignKey = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])).privateKey;
});

beforeEach(() => {
  captureException.mockClear();
  vi.spyOn(console, "info").mockImplementation(() => {});
  rateWindows = new Map();
  preferenceRows = [];
  createMatchAnswer = savedAs("created");
  matchDetailAnswer = foundMatch;
  eventStatsAnswer = groupEventStats;
  competitionAnswer = () => groupCompetition();
  addEventsAnswer = addedAs("added");
  removeEventAnswer = removedAs("removed");
  updateMatchAnswer = updatedAs("updated", ["sets"]);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("MCP_RESOURCE_URL", `${ORIGIN}/api/mcp`);
  vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", `other-client, ${CLIENT_ID}`);
  stubSupabase();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list" };

describe("MCP authorization boundary", () => {
  it("challenges unauthenticated requests with the path-aware metadata URL", async () => {
    const response = await rpc(listTools);
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate")!;
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-expose-headers")).toContain("WWW-Authenticate");
    expect(restCalls()).toHaveLength(0);
  });

  it("never reads a token from the query string", async () => {
    const token = await sign(claims());
    const response = await rpc(listTools, undefined, `${ORIGIN}/api/mcp?access_token=${token}&token=${token}`);
    expect(response.status).toBe(401);
  });

  it.each([
    ["an ordinary app session (no client_id)", { client_id: undefined }],
    ["another issuer", { iss: "https://evil.supabase.co/auth/v1" }],
    ["an expired token", { exp: Math.floor(Date.now() / 1000) - 10 }],
    ["an anonymous user", { is_anonymous: true }],
    ["a service role", { role: "service_role" }],
    ["another audience", { aud: "https://other.example" }],
  ])("rejects %s with 401 invalid_token", async (_label, overrides) => {
    const response = await rpc(listTools, await sign(claims(overrides)));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    // Refused from the claims alone: no call to Supabase, so no amplification.
    expect(database).not.toHaveBeenCalled();
  });

  it("refuses forged tokens that could never pass without calling Supabase", async () => {
    // An unknown kid and an HS256 token both make getClaims ask Supabase Auth.
    const forge = (header: Record<string, string>, overrides: Record<string, unknown>) =>
      `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims(overrides)))}.${base64url("forged")}`;
    const tokens = [
      forge({ alg: "ES256", typ: "JWT", kid: "unknown-key" }, { iss: "https://evil.supabase.co/auth/v1" }),
      forge({ alg: "HS256", typ: "JWT" }, { client_id: undefined }),
      forge({ alg: "HS256", typ: "JWT" }, { client_id: "99999999-9999-4999-8999-999999999999" }),
      "a.b.c",
    ];
    for (const token of tokens) expect([401, 403]).toContain((await rpc(listTools, token)).status);
    expect(database).not.toHaveBeenCalled();
  });

  it("still verifies the signature of tokens whose claims look right", async () => {
    const forged = `${base64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "test-key" }))}.${base64url(JSON.stringify(claims()))}.${base64url("forged")}`;
    expect((await rpc(listTools, forged)).status).toBe(401);
    expect(restCalls()).toHaveLength(0);
  });

  it("rejects tokens signed by another key and tampered tokens", async () => {
    expect((await rpc(listTools, await sign(claims(), foreignKey))).status).toBe(401);
    const [header, , signature] = (await sign(claims())).split(".");
    const forged = `${header}.${base64url(JSON.stringify(claims({ sub: "55555555-5555-4555-8555-555555555555" })))}.${signature}`;
    expect((await rpc(listTools, forged)).status).toBe(401);
    expect((await rpc(listTools, "not-a-jwt")).status).toBe(401);
  });

  it("accepts valid users without a user allowlist", async () => {
    const response = await rpc(listTools, await sign(claims()));
    expect(response.status).toBe(200);
  });

  it("returns 403 insufficient_scope for clients that are not allowlisted", async () => {
    // A 401 would send the client back through sign-in, which cannot help.
    const response = await rpc(listTools, await sign(claims({ client_id: "99999999-9999-4999-8999-999999999999" })));
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
    expect(restCalls()).toHaveLength(0);
  });

  it("admits dynamic ChatGPT clients only after verifying their token", async () => {
    vi.stubEnv("MCP_SELF_SERVICE_ENABLED", "true");
    vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
    // Its own ID: an admitted client is remembered for a minute, across tests too.
    const client_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
    stubSupabase((url) => url.pathname === `/auth/v1/admin/oauth/clients/${client_id}`
      ? Response.json({ client_id, registration_type: "dynamic", redirect_uris: ["https://chatgpt.com/connector/oauth/test"] })
      : undefined);
    expect((await rpc(listTools, await sign(claims({ client_id }), foreignKey))).status).toBe(401);
    expect(database.mock.calls.some(([url]) => String(url).includes("/admin/oauth/"))).toBe(false);
    expect((await rpc(listTools, await sign(claims({ client_id })))).status).toBe(200);
  });

  it.each([
    ["an untrusted destination", 200, { client_id: CLIENT_ID, registration_type: "dynamic", redirect_uris: ["https://evil.test/callback"] }, 403],
    ["a removed registration", 404, { message: "not found" }, 403],
    ["a registry outage", 503, { message: "unavailable" }, 500],
  ])("refuses dynamic clients with %s", async (_label, status, body, expected) => {
    vi.stubEnv("MCP_SELF_SERVICE_ENABLED", "true");
    vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
    stubSupabase((url) => url.pathname.includes("/admin/oauth/") ? Response.json(body, { status: Number(status) }) : undefined);
    expect((await rpc(listTools, await sign(claims()))).status).toBe(expected);
    expect(restCalls()).toHaveLength(0);
  });

  describe("remembering an admitted self-service client", () => {
    /** What the registry answers; tests replace it to simulate a change there. */
    let registry: (clientId: string) => Response;
    const registered = (client_id: string) => Response.json({
      client_id, registration_type: "dynamic", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
    });
    const removed = () => Response.json({ message: "not found" }, { status: 404 });
    const lookups = () => database.mock.calls.filter(([url]) => String(url).includes("/admin/oauth/")).length;
    const status = async (client_id: string) => (await rpc(listTools, await sign(claims({ client_id })))).status;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.stubEnv("MCP_SELF_SERVICE_ENABLED", "true");
      vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", "");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
      registry = registered;
      stubSupabase((url) => url.pathname.includes("/admin/oauth/") ? registry(url.pathname.split("/").at(-1)!) : undefined);
    });
    afterEach(() => vi.useRealTimers());

    it("asks the registry again after a minute, and then refuses a removed client", async () => {
      const client = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
      const start = Date.now();
      expect(await status(client)).toBe(200);
      registry = removed;
      vi.setSystemTime(start + 59_999);
      expect(await status(client)).toBe(200);
      expect(lookups()).toBe(1);
      // Requests in between don't extend the minute.
      vi.setSystemTime(start + 60_000);
      expect(await status(client)).toBe(403);
      expect(lookups()).toBe(2);
    });

    it("never remembers a refusal or an outage", async () => {
      const client = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
      registry = removed;
      expect(await status(client)).toBe(403);
      registry = () => Response.json({ message: "unavailable" }, { status: 503 });
      expect(await status(client)).toBe(500);
      registry = registered;
      expect(await status(client)).toBe(200);
      expect(lookups()).toBe(3);
    });

    it("refuses a remembered client as soon as self-service is off", async () => {
      const client = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
      expect(await status(client)).toBe(200);
      vi.stubEnv("MCP_SELF_SERVICE_ENABLED", "false");
      expect(await status(client)).toBe(403);
    });

    it("refuses a manual client as soon as it leaves the allowlist", async () => {
      const client = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5";
      registry = removed;
      vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", client);
      expect(await status(client)).toBe(200);
      vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", "");
      expect(await status(client)).toBe(403);
    });
  });

  it("denies every client when the client allowlist is empty", async () => {
    vi.stubEnv("MCP_ALLOWED_CLIENT_IDS", "");
    expect((await rpc(listTools, await sign(claims()))).status).toBe(403);
  });

  it("answers 500, not 401, when the signing keys cannot be fetched", async () => {
    // A 401 would make clients discard a valid token and restart sign-in.
    stubSupabase((url) => url.pathname.endsWith("jwks.json") ? new Response("down", { status: 503 }) : undefined);
    // Use a fresh kid so the process-wide JWKS cache cannot answer.
    const header = base64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "rotated-key" }));
    const [, body, signature] = (await sign(claims())).split(".");
    const response = await rpc(listTools, `${header}.${body}.${signature}`);
    expect(response.status).toBe(500);
  });

  it("answers CORS preflights", async () => {
    const response = OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-headers")).toContain("Authorization");
  });
});

describe("MCP protocol and tools", () => {
  it("initializes and advertises the read tools and the write tools", async () => {
    const token = await sign(claims());
    const init = await rpc({
      jsonrpc: "2.0", id: 0, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }, token);
    expect(init.status).toBe(200);
    expect((await payload(init)).result.serverInfo.name).toBe("padelaso");

    const { result } = await payload(await rpc(listTools, token));
    const tools = result.tools as { name: string; annotations: Record<string, boolean>; outputSchema?: object }[];
    expect(tools.map((t) => t.name).sort())
      .toEqual(["add_match_events", "compare_players", "create_match", "get_elo_ratings", "get_group_stats", "get_match",
        "get_pair_stats", "get_player_stats", "get_season_standings", "list_groups", "list_matches", "list_players",
        "remove_match_event", "update_match"]);
    const writes = ["create_match", "add_match_events", "remove_match_event", "update_match"];
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: !writes.includes(tool.name),
        destructiveHint: ["remove_match_event", "update_match"].includes(tool.name),
        idempotentHint: tool.name !== "create_match",
        openWorldHint: false,
      });
      expect(tool.outputSchema).toBeDefined();
    }
  });

  it("reads as the caller, with the caller's token and the public key only", async () => {
    const token = await sign(claims());
    const result = await callTool("list_groups", {}, token);
    expect(result.structuredContent).toEqual({ groups: [groupRow] });
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);

    const [, init] = restCalls()[0];
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${token}`);
    expect(headers.get("apikey")).toBe("anon-key");
  });

  it("sends only MCP tool name, duration and outcome from the actual route", async () => {
    captureAnalytics.mockClear();
    const result = await callTool("list_players", { group_id: GROUP_ID, name: "LUCIA" });
    expect(result.structuredContent.players[0].name).toBe("Lucía");
    await vi.waitFor(() => {
      expect(captureAnalytics).toHaveBeenCalledTimes(1);
      expect(captureAnalytics.mock.calls[0]?.[0]).toMatchObject({
        distinctId: "padelaso-mcp",
        event: "$mcp_tool_call",
      });
      const { properties } = captureAnalytics.mock.calls[0]![0];
      expect(properties).toEqual({
        $mcp_tool_name: "list_players",
        $mcp_duration_ms: expect.any(Number),
        $mcp_is_error: false,
      });
    });
  });

  it("reports MCP failures without the error text or a separate exception event", async () => {
    captureAnalytics.mockClear();
    const result = await callTool("list_matches", { group_id: "synthetic-private-input" });
    expect(result.isError).toBe(true);
    await vi.waitFor(() => {
      expect(captureAnalytics).toHaveBeenCalledTimes(1);
      expect(captureAnalytics.mock.calls[0]?.[0]).toMatchObject({
        distinctId: "padelaso-mcp",
        event: "$mcp_tool_call",
      });
      expect(captureAnalytics.mock.calls[0]![0].properties).toEqual({
        $mcp_tool_name: "list_matches",
        $mcp_duration_ms: expect.any(Number),
        $mcp_is_error: true,
      });
    });
  });

  it("finds players ignoring case and accents and marks the caller", async () => {
    const result = await callTool("list_players", { group_id: GROUP_ID, name: "LUCIA" });
    expect(result.structuredContent.players).toEqual([{ id: LUCIA, name: "Lucía", emoji: "🦄", isYou: false }]);
    const all = await callTool("list_players", { group_id: GROUP_ID });
    expect(all.structuredContent.players.find((p: { isYou: boolean }) => p.isYou).id).toBe(ANA);
    expect(JSON.stringify(all.structuredContent)).not.toContain(USER_ID);
  });

  it("lists matches with names, winners and paging", async () => {
    const result = await callTool("list_matches", { group_id: GROUP_ID, limit: 2 });
    const { matches: listed, nextOffset } = result.structuredContent;
    expect(nextOffset).toBe(2);
    expect(listed).toHaveLength(2);
    expect(listed[0]).toEqual({
      id: "m3", date: "2026-11-10T19:00:00.000Z", court: 2,
      team1: { players: [{ id: ANA, name: "Ana" }, { id: PABLO, name: "Pablo" }], setsWon: 2 },
      team2: { players: [{ id: LUCIA, name: "Lucía" }, { id: MARTA, name: "Marta" }], setsWon: 0 },
      sets: [{ team1: 6, team2: 4 }, { team1: 6, team2: 3 }],
      winner: "team1",
      finished: true,
    });
    expect(listed[1].team2.players[1]).toEqual({ id: GONE, name: null });

    const [input] = restCalls().find(([u]) => String(u).includes("/matches"))!;
    const url = new URL(String(input));
    expect(url.searchParams.get("group_id")).toBe(`eq.${GROUP_ID}`);
    expect(url.searchParams.get("order")).toBe("date.desc,created_at.desc,id.desc");
  });

  it("says a live match is unfinished and names no winner yet (MAR-664)", async () => {
    const live = { ...match("live", "2026-11-12T19:00:00Z", [ANA, PABLO], [LUCIA, MARTA], [[6, 1]]), finished_at: null };
    matches.unshift(live);
    try {
      const result = await callTool("list_matches", { group_id: GROUP_ID, limit: 2 });
      const [first, second] = result.structuredContent.matches;
      expect([first.id, first.finished, first.winner]).toEqual(["live", false, null]);
      expect([second.id, second.finished, second.winner]).toEqual(["m3", true, "team1"]);
    } finally {
      matches.shift();
    }
  });

  it("filters matches by player inside the database query", async () => {
    await callTool("list_matches", { group_id: GROUP_ID, player_id: PABLO });
    const [input] = restCalls().find(([u]) => String(u).includes("/matches"))!;
    expect(new URL(String(input)).searchParams.get("or")).toBe(`(team1.cs.{${PABLO}},team2.cs.{${PABLO}})`);
  });

  it("computes stats with the shared domain rules", async () => {
    const result = await callTool("get_player_stats", { group_id: GROUP_ID, player_id: ANA });
    const expected = calculatePlayerStats(ANA, matches.map(mapMatch));
    const stats = result.structuredContent;
    expect(stats).toMatchObject({
      player: { id: ANA, name: "Ana", isYou: true },
      matches: expected.matches, wins: expected.wins, losses: expected.losses,
      currentStreak: expected.currentStreak, bestStreak: expected.bestStreak,
      undecided: 0, winRate: 0.667, recentForm: ["W", "L", "W"],
    });
    // No win-rate ranking: the Elo rating is the one ranking of playing level.
    expect(stats).not.toHaveProperty("ranking");
    expect(stats.partners[0]).toEqual({ id: PABLO, name: "Pablo", matches: 2, wins: 2, winRate: 1 });
  });

  it("adds the player's Elo rating and current season place, kept apart from the win rate (MAR-245)", async () => {
    const result = await callTool("get_player_stats", { group_id: GROUP_ID, player_id: ANA });
    expect(result.isError).toBeFalsy();
    const { elo, season } = result.structuredContent;
    // 1500 + 20.4 three times − 20.4 once; shown as whole numbers, changes as the shown difference.
    expect(elo).toEqual({
      rating: 1541, provisional: true, matches: 4, highest: 1541,
      recentChanges: [
        { matchId: "m3", date: "2026-11-10T19:00:00.000Z", result: "win", change: 21, rating: 1541 },
        { matchId: "m2", date: "2026-11-03T19:00:00.000Z", result: "loss", change: -21, rating: 1520 },
        { matchId: "m1", date: "2026-10-27T19:00:00.000Z", result: "win", change: 21, rating: 1541 },
        { matchId: "m0", date: "2026-09-20T19:00:00.000Z", result: "win", change: 20, rating: 1520 },
      ],
      nextOffset: null,
    });
    expect(season).toEqual({
      id: "2026-Q4", name: "Temporada T4 2026", status: "active", statusLabel: "En curso",
      startsOn: "2026-10-01", endsOn: "2026-12-31",
      rank: 2, points: 7, matches: 3, wins: 2, draws: 0, losses: 1, gameDifference: 2,
    });
    const [, init] = restCalls().find(([u]) => String(u).includes("/rpc/get_group_competition"))!;
    expect(JSON.parse(String(init?.body))).toEqual({ p_group_id: GROUP_ID });
  });

  it("pages through the player's whole Elo history, newest first", async () => {
    const changes = async (args: Record<string, number>) => {
      const result = await callTool("get_player_stats", { group_id: GROUP_ID, player_id: ANA, ...args });
      const { recentChanges, nextOffset } = result.structuredContent.elo;
      return [recentChanges.map((c: { matchId: string }) => c.matchId), nextOffset];
    };
    expect(await changes({ elo_limit: 2 })).toEqual([["m3", "m2"], 2]);
    expect(await changes({ elo_limit: 2, elo_offset: 2 })).toEqual([["m1", "m0"], null]);
    expect(await changes({ elo_offset: 4 })).toEqual([[], null]);
    expect(await changes({ elo_offset: 20_000 })).toEqual([[], null]);
  });

  it("leaves the season out when the group turned seasons off, and Elo out before a rated match", async () => {
    competitionAnswer = () => ({ ...groupCompetition(false), ratingEvents: [] });
    const result = await callTool("get_player_stats", { group_id: GROUP_ID, player_id: ANA });
    expect(result.structuredContent).toMatchObject({ matches: 3, wins: 2, elo: null, season: null });
  });

  it("treats other groups as missing, without leaking whether they exist", async () => {
    const other = "66666666-6666-4666-8666-666666666666";
    const result = await callTool("get_player_stats", { group_id: other, player_id: ANA });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(result.structuredContent).toBeUndefined();
  });

  it("rejects players from outside the group", async () => {
    const result = await callTool("get_player_stats", { group_id: GROUP_ID, player_id: GONE });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Player not found/);
  });

  it("validates arguments before touching the database", async () => {
    const result = await callTool("list_matches", { group_id: "not-a-uuid" });
    expect(result.isError).toBe(true);
    expect(restCalls()).toHaveLength(0);
  });

  it("hides database errors from the client", async () => {
    stubSupabase((url) => url.pathname === "/rest/v1/groups"
      ? Response.json({ message: "relation secret_table does not exist", code: "42P01" }, { status: 500 })
      : undefined);
    const result = await callTool("list_groups");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).not.toContain("secret_table");
  });
});

describe("group, pair and rivalry stats", () => {
  const ana = { id: ANA, name: "Ana" };
  const pablo = { id: PABLO, name: "Pablo" };
  const lucia = { id: LUCIA, name: "Lucía" };
  const marta = { id: MARTA, name: "Marta" };
  const gone = { id: GONE, name: null };
  const other = "66666666-6666-4666-8666-666666666666";

  /** A successful call: the SDK has checked structuredContent against the output schema. */
  async function stats(name: string, args: Record<string, unknown>) {
    const result = await callTool(name, args);
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
    return result.structuredContent;
  }

  it("lists results like the stats page, unranked, with pairs and rivalries", async () => {
    const result = await stats("get_group_stats", { group_id: GROUP_ID });
    expect(result.period).toBe("all");
    expect(result.matches).toBe(3);
    // Most matches first, then by name, whatever the win rate; the deleted
    // player is left out, as on the stats page.
    expect(result).not.toHaveProperty("ranking");
    expect(result.results).toEqual({
      players: 4,
      top: [
        { id: ANA, name: "Ana", matches: 3, wins: 2, losses: 1, winRate: 0.667, undecided: 0, currentStreak: 1 },
        { id: PABLO, name: "Pablo", matches: 3, wins: 3, losses: 0, winRate: 1, undecided: 0, currentStreak: 3 },
        { id: LUCIA, name: "Lucía", matches: 3, wins: 0, losses: 3, winRate: 0, undecided: 0, currentStreak: -3 },
        { id: MARTA, name: "Marta", matches: 2, wins: 0, losses: 2, winRate: 0, undecided: 0, currentStreak: -2 },
      ],
    });
    expect(result.pairs).toEqual({
      by: "matches",
      minimumMatches: null,
      total: 4,
      top: [
        { players: [ana, pablo], matches: 2, wins: 2, losses: 0, winRate: 1, currentStreak: 2 },
        { players: [lucia, marta], matches: 2, wins: 0, losses: 2, winRate: 0, currentStreak: -2 },
        { players: [pablo, gone], matches: 1, wins: 1, losses: 0, winRate: 1, currentStreak: 1 },
        { players: [ana, lucia], matches: 1, wins: 0, losses: 1, winRate: 0, currentStreak: -1 },
      ],
    });
    expect(result.rivalries).toEqual({
      total: 2,
      top: [
        { pair1: [ana, pablo], pair2: [lucia, marta], matches: 2, pair1Wins: 2, pair2Wins: 0 },
        { pair1: [ana, lucia], pair2: [pablo, gone], matches: 1, pair1Wins: 0, pair2Wins: 1 },
      ],
    });
  });

  it("orders pairs by win rate only among pairs with enough matches", async () => {
    const result = await stats("get_group_stats", { group_id: GROUP_ID, pairs_by: "winRate" });
    expect(result.pairs).toEqual({ by: "winRate", minimumMatches: 3, total: 0, top: [] });
  });

  it.each([
    ["all", 5],
    ["2026", 5],
    ["2025", 0],
    ["2026-Q4", 4],
    ["2026-Q3", 0],
    ["2026-Q1", 1],
  ])("limits every list to the period %s, in the group's time zone", async (period, played) => {
    // In UTC m5 is 30 September and m4 is New Year's Eve 2025; in Madrid they are 1 October and New Year's Day 2026.
    const games = [
      ...matches,
      match("m5", "2026-09-30T22:30:00Z", [ANA, PABLO], [LUCIA, MARTA], [[6, 0]]),
      match("m4", "2025-12-31T23:30:00Z", [ANA, PABLO], [LUCIA, MARTA], [[6, 0]]),
    ];
    stubSupabase((url) => url.pathname === "/rest/v1/matches"
      ? Response.json(games, { headers: { "Content-Range": `0-${games.length - 1}/${games.length}` } })
      : undefined);
    const result = await stats("get_group_stats", { group_id: GROUP_ID, period });
    expect(result).toMatchObject({ period, matches: played });
  });

  it("caps the results at ten, pairs and rivalries at five", async () => {
    const many = Array.from({ length: 12 }, (_, i) => `55555555-5555-4555-8555-5555555555${String(i).padStart(2, "0")}`);
    const roster = many.map((id, i) => ({ id, name: `P${i}`, emoji: "🎾", user_id: null }));
    const games = many.map((id, i) => match(`g${i}`, "2026-11-20T19:00:00Z",
      [id, many[(i + 1) % 12]], [many[(i + 2) % 12], many[(i + 3) % 12]], [[6, i % 6]]));
    stubSupabase((url) => url.pathname === "/rest/v1/players" ? Response.json(roster)
      : url.pathname === "/rest/v1/matches"
        ? Response.json(games, { headers: { "Content-Range": `0-${games.length - 1}/${games.length}` } })
        : undefined);
    const result = await stats("get_group_stats", { group_id: GROUP_ID });
    expect(result.results.players).toBe(12);
    expect(result.results.top).toHaveLength(10);
    expect(result.pairs.total).toBe(12);
    expect(result.pairs.top).toHaveLength(5);
    expect(result.rivalries.total).toBe(12);
    expect(result.rivalries.top).toHaveLength(5);
  });

  it("adds event leaderboards with single-match records, as the stats page computes them", async () => {
    const result = await stats("get_group_stats", { group_id: GROUP_ID });
    const [request] = restCalls().filter(([u]) => String(u).includes("/rpc/get_group_event_stats"));
    expect(JSON.parse(String(request[1]?.body))).toEqual({ p_group_id: GROUP_ID });
    expect(result.events).toEqual({
      total: 6,
      minimumMatches: 3,
      leaderboards: [
        {
          type: "vibora", label: "Víbora letal", total: 4,
          leaders: [
            { player: ana, count: 3, matchesPlayed: 3, perMatch: 1, eligible: true },
            { player: pablo, count: 1, matchesPlayed: 3, perMatch: 0.333, eligible: true },
          ],
          record: { player: ana, count: 2, matchId: "m1", date: "2026-10-27T19:00:00.000Z" },
        },
        {
          // A deleted player keeps their events, without a name.
          type: "ace", label: "Ace", total: 1,
          leaders: [{ player: gone, count: 1, matchesPlayed: 1, perMatch: 1, eligible: false }],
          record: { player: gone, count: 1, matchId: "m2", date: "2026-11-03T19:00:00.000Z" },
        },
        {
          type: "globo", label: "Globo perfecto", total: 1,
          leaders: [{ player: lucia, count: 1, matchesPlayed: 3, perMatch: 0.333, eligible: true }],
          record: { player: lucia, count: 1, matchId: "m3", date: "2026-11-10T19:00:00.000Z" },
        },
      ],
    });
  });

  it("counts only the period's events, but MVP votes for all time", async () => {
    const all = await stats("get_group_stats", { group_id: GROUP_ID });
    const lastYear = await stats("get_group_stats", { group_id: GROUP_ID, period: "2025" });
    expect(all.events.total).toBe(6);
    expect(lastYear.events).toMatchObject({ total: 0, leaderboards: [] });
    // Play-of-the-match votes are left out; every MVP vote still counts in a period without matches.
    const mvp = { period: "all", votes: 3, top: [{ player: ana, votes: 2 }, { player: pablo, votes: 1 }] };
    expect(all.mvp).toEqual(mvp);
    expect(lastYear.mvp).toEqual(mvp);
  });

  it("lists every event type, with up to three leaders each", async () => {
    const types = ["vibora", "globo", "ace", "puntazo", "remate", "cinta", "chiquita", "cano", "magic", "tomahawk", "pelotazo"];
    const events = types.flatMap((type, i) => Array.from({ length: types.length - i }, (_, n) => ({
      matchId: "m3", playerId: [ANA, PABLO, LUCIA, MARTA][n % 4], type,
    })));
    eventStatsAnswer = () => ({ status: "found", events, votes: [] });
    const result = await stats("get_group_stats", { group_id: GROUP_ID });
    expect(result.events.leaderboards.map((b: { type: string }) => b.type)).toEqual(types);
    expect(result.events.leaderboards[0].leaders).toHaveLength(3);
    // An event type Padelaso no longer offers keeps its stored name as its label.
    expect(result.events.leaderboards.find((b: { type: string }) => b.type === "puntazo").label).toBe("puntazo");
    expect(result.mvp).toEqual({ period: "all", votes: 0, top: [] });
  });

  it("treats the group as missing when the event stats find no membership", async () => {
    eventStatsAnswer = () => ({ status: "rejected", code: "GROUP_NOT_FOUND", message: "Group not found." });
    const result = await callTool("get_group_stats", { group_id: GROUP_ID });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(result.structuredContent).toBeUndefined();
  });

  it("compares two players, as partners and against each other", async () => {
    const result = await stats("compare_players", { group_id: GROUP_ID, player_ids: [ANA, PABLO] });
    expect(result.players).toEqual([
      { id: ANA, name: "Ana", emoji: "🦊", isYou: true, matches: 3, wins: 2, losses: 1, winRate: 0.667, undecided: 0 },
      { id: PABLO, name: "Pablo", emoji: "🐻", isYou: false, matches: 3, wins: 3, losses: 0, winRate: 1, undecided: 0 },
    ]);
    expect(result.together).toEqual({ matches: 2, wins: 2, losses: 0, winRate: 1, currentStreak: 2 });
    // Only m2 had them on opposite teams, and Pablo's side won it.
    expect(result.against).toEqual({ matches: 1, player1Wins: 0, player2Wins: 1 });
  });

  it.each([
    ["get_player_stats", { player_id: ANA }],
    ["get_group_stats", {}],
    ["compare_players", { player_ids: [ANA, LUCIA] }],
    ["get_pair_stats", { player_ids: [ANA, PABLO] }],
  ])("%s ignores a match still scored live, with its events and votes (MAR-558)", async (name, args) => {
    const call = () => stats(name, { group_id: GROUP_ID, ...args });
    const finishedOnly = await call();
    const { events, votes } = groupEventStats();
    eventStatsAnswer = () => ({
      status: "found",
      events: [...events, { matchId: "live", playerId: LUCIA, type: "ace" }],
      votes: [...votes, { matchId: "live", voteType: "mvp", votedForPlayerId: LUCIA }],
    });
    const live = { ...match("live", "2026-11-12T19:00:00Z", [ANA, PABLO], [LUCIA, MARTA], [[1, 6]]), finished_at: null };
    matches.unshift(live);
    try {
      expect(await call()).toEqual(finishedOnly);
    } finally {
      matches.shift();
    }
  });

  it("returns empty records for players who never met", async () => {
    const result = await stats("compare_players", { group_id: GROUP_ID, player_ids: [LUCIA, MARTA] });
    expect(result.against).toEqual({ matches: 0, player1Wins: 0, player2Wins: 0 });
    expect(result.together).toEqual({ matches: 2, wins: 0, losses: 2, winRate: 0, currentStreak: -2 });
  });

  it("describes one pair and its rivals, in either player order", async () => {
    const result = await stats("get_pair_stats", { group_id: GROUP_ID, player_ids: [MARTA, LUCIA] });
    expect(result).toMatchObject({
      players: [{ id: MARTA, name: "Marta" }, { id: LUCIA, name: "Lucía" }],
      matches: 2, wins: 0, losses: 2, winRate: 0, currentStreak: -2,
      rivalries: { total: 1, top: [{ opponents: [ana, pablo], matches: 2, wins: 0, losses: 2 }] },
    });
    const never = await stats("get_pair_stats", { group_id: GROUP_ID, player_ids: [PABLO, MARTA] });
    expect(never).toMatchObject({ matches: 0, wins: 0, losses: 0, winRate: 0, currentStreak: 0, rivalries: { total: 0, top: [] } });
  });

  it.each([
    ["get_group_stats", {}],
    ["compare_players", { player_ids: [ANA, PABLO] }],
    ["get_pair_stats", { player_ids: [ANA, PABLO] }],
  ])("%s treats a group the caller isn't in as missing", async (name, args) => {
    const result = await callTool(name, { group_id: other, ...args });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(result.structuredContent).toBeUndefined();
  });

  it.each(["compare_players", "get_pair_stats"])("%s needs two different players of the group", async (name) => {
    const same = await callTool(name, { group_id: GROUP_ID, player_ids: [ANA, ANA] });
    expect(same.isError).toBe(true);
    expect(same.content[0].text).toMatch(/two different players/);
    const outside = await callTool(name, { group_id: GROUP_ID, player_ids: [ANA, GONE] });
    expect(outside.isError).toBe(true);
    expect(outside.content[0].text).toMatch(/Player not found/);
    const bad = await callTool(name, { group_id: GROUP_ID, player_ids: [ANA], period: "2026" });
    expect(bad.isError).toBe(true);
    const badPeriod = await callTool(name, { group_id: GROUP_ID, player_ids: [ANA, PABLO], period: "30d" });
    expect(badPeriod.isError).toBe(true);
    expect(badPeriod.content[0].text).toMatch(/a season such as 2026-Q4/);
  });
});

describe("seasons, Elo and awards (MAR-245)", () => {
  const ana = { id: ANA, name: "Ana" };
  const pablo = { id: PABLO, name: "Pablo" };
  const lucia = { id: LUCIA, name: "Lucía" };
  const marta = { id: MARTA, name: "Marta" };
  const gone = { id: GONE, name: null };

  async function read(name: string, args: Record<string, unknown>) {
    const result = await callTool(name, { group_id: GROUP_ID, ...args });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
    return result.structuredContent;
  }

  it("shows the current season by default, as the stats page opens it", async () => {
    const result = await read("get_season_standings", {});
    expect(result.season).toEqual({
      id: "2026-Q4", name: "Temporada T4 2026", status: "active", statusLabel: "En curso",
      startsOn: "2026-10-01", endsOn: "2026-12-31", timezone: "Europe/Madrid", retroactive: false, correctedAt: null,
    });
    expect(result.seasons.map((s: { id: string; status: string; hasMatches: boolean }) => [s.id, s.status, s.hasMatches]))
      .toEqual([["2026-Q4", "active", true], ["2026-Q3", "closed", true]]);
    expect(result.standings).toEqual({
      minimumMatches: 6,
      total: 4,
      players: [
        { rank: 1, player: pablo, isYou: false, points: 9, matches: 3, wins: 3, draws: 0, losses: 0, gameDifference: 12, meetsMinimum: false, elo: 1561 },
        { rank: 2, player: ana, isYou: true, points: 7, matches: 3, wins: 2, draws: 0, losses: 1, gameDifference: 2, meetsMinimum: false, elo: 1541 },
        { rank: 3, player: lucia, isYou: false, points: 3, matches: 3, wins: 0, draws: 0, losses: 3, gameDifference: -11, meetsMinimum: false, elo: 1418 },
        { rank: 4, player: marta, isYou: false, points: 2, matches: 2, wins: 0, draws: 0, losses: 2, gameDifference: -11, meetsMinimum: false, elo: 1439 },
      ],
      nextOffset: null,
    });
    // By player id, as the apps order them. An open season's awards can still change hands.
    expect(result.awards).toEqual([ana, pablo, lucia].map((player) => ({
      award: "most_matches", name: "Incombustible", player, state: "live", weekStart: null, evidence: { matches: 3 },
    })));
  });

  it("shows a past season with its final awards and deleted players unnamed", async () => {
    const result = await read("get_season_standings", { season: "2026-Q3" });
    expect(result.season).toMatchObject({ id: "2026-Q3", status: "closed", statusLabel: "Cerrada", retroactive: true });
    expect(result.standings.players.map((p: { rank: number; player: object; points: number; elo: number | null }) =>
      [p.rank, p.player, p.points, p.elo])).toEqual([[1, ana, 3, 1541], [1, gone, 3, 1541], [3, lucia, 1, 1418], [3, marta, 1, 1439]]);
    expect(result.awards.map((a: { player: object; state: string }) => [a.player, a.state]))
      .toEqual([[ana, "final"], [gone, "final"]]);
  });

  it("shows a quarter nobody has played in yet as the current season, without matches", async () => {
    competitionAnswer = () => ({ ...groupCompetition(), standings: groupCompetition().standings.filter((s) => s.quarter === 3) });
    const result = await read("get_season_standings", {});
    expect(result.season).toMatchObject({ id: "2026-Q4", status: "active" });
    expect(result.seasons.map((s: { id: string; hasMatches: boolean }) => [s.id, s.hasMatches]))
      .toEqual([["2026-Q4", false], ["2026-Q3", true]]);
    expect(result.standings).toMatchObject({ total: 0, players: [], nextOffset: null });
  });

  it("pages the standings", async () => {
    const first = await read("get_season_standings", { limit: 3 });
    expect(first.standings.players.map((p: { player: { id: string } }) => p.player.id)).toEqual([PABLO, ANA, LUCIA]);
    expect(first.standings).toMatchObject({ total: 4, nextOffset: 3 });
    const second = await read("get_season_standings", { limit: 3, offset: 3 });
    expect(second.standings.players.map((p: { rank: number }) => p.rank)).toEqual([4]);
    expect(second.standings.nextOffset).toBeNull();
    expect((await read("get_season_standings", { offset: 10 })).standings).toMatchObject({ players: [], nextOffset: null });
  });

  it("refuses malformed seasons before reading, and names the group's seasons for an unknown one", async () => {
    for (const season of ["Q4-2026", "2026-Q5", "2026-q4", "2026-Q4; drop"]) {
      const result = await callTool("get_season_standings", { group_id: GROUP_ID, season });
      expect(result.isError).toBe(true);
    }
    expect(restCalls()).toHaveLength(0);

    const result = await callTool("get_season_standings", { group_id: GROUP_ID, season: "2025-Q1" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Season 2025-Q1 not found in Los del jueves. Its seasons are 2026-Q4, 2026-Q3.");
  });

  it("says seasons are off instead of showing a hidden table", async () => {
    competitionAnswer = () => groupCompetition(false);
    const result = await callTool("get_season_standings", { group_id: GROUP_ID });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/turned off.*get_elo_ratings/);
    expect(JSON.stringify(result)).not.toContain(PABLO);
  });

  it.each(["get_season_standings", "get_elo_ratings"])("%s treats other groups as missing", async (name) => {
    const other = await callTool(name, { group_id: "66666666-6666-4666-8666-666666666666" });
    expect(other.isError).toBe(true);
    expect(other.content[0].text).toMatch(/Group not found/);
    // Membership is checked again in the database, which answers the same way.
    competitionAnswer = () => ({ status: "rejected", code: "GROUP_NOT_FOUND", message: "Group not found." });
    const raced = await callTool(name, { group_id: GROUP_ID });
    expect(raced.isError).toBe(true);
    expect(raced.content[0].text).toMatch(/Group not found/);
  });

  it("ranks Elo ratings as the stats page, calibrating players unranked after the rest, without deleted players", async () => {
    const first = await read("get_elo_ratings", { limit: 2 });
    expect(first).toEqual({
      group: groupRow,
      initialRating: 1500,
      calibrationMatches: 10,
      ratedPlayers: 4,
      players: [
        { position: 1, player: pablo, isYou: false, rating: 1561, provisional: false, matches: 13, lastChange: 20 },
        { position: null, player: ana, isYou: true, rating: 1541, provisional: true, matches: 4, lastChange: 21 },
      ],
      nextOffset: 2,
    });
    const second = await read("get_elo_ratings", { limit: 2, offset: 2 });
    expect(second.players.map((p: { position: number | null; player: object; lastChange: number }) => [p.position, p.player, p.lastChange]))
      .toEqual([[null, marta, -20], [null, lucia, -21]]);
    expect(second.nextOffset).toBeNull();
  });

  it("keeps Elo when the group turned seasons off", async () => {
    competitionAnswer = () => groupCompetition(false);
    expect((await read("get_elo_ratings", {})).ratedPlayers).toBe(4);
  });
});

describe("create_match", () => {
  const valid = {
    group_id: GROUP_ID,
    team1: [ANA, PABLO],
    team2: [LUCIA, MARTA],
    sets: [{ team1: 6, team2: 4 }, { team1: 3, team2: 6 }, { team1: 7, team2: 5 }],
  };
  const rpcCalls = () => restCalls().filter(([input]) => String(input).includes("/rpc/create_match"));

  it("saves through the create_match function as the caller", async () => {
    const token = await sign(claims());
    const result = await callTool("create_match", {
      ...valid,
      played_at: "2026-11-14T19:00:00+01:00",
      court: 3,
      events: [{ player_id: ANA, type: "ace" }, { player_id: MARTA, type: "salvada_top" }],
      idempotency_key: "c7c1a4f6-1f0e-4a8e-9f4c-3d1b2a6e5f70",
    }, token);

    expect(result.isError).toBeFalsy();
    const [[, init]] = rpcCalls();
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      p_request: {
        groupId: GROUP_ID,
        team1: [ANA, PABLO],
        team2: [LUCIA, MARTA],
        sets: [{ team1Score: 6, team2Score: 4 }, { team1Score: 3, team2Score: 6 }, { team1Score: 7, team2Score: 5 }],
        date: "2026-11-14T18:00:00.000Z",
        courtNumber: 3,
        events: [{ playerId: ANA, type: "ace" }, { playerId: MARTA, type: "salvada_top" }],
        idempotencyKey: "c7c1a4f6-1f0e-4a8e-9f4c-3d1b2a6e5f70",
      },
    });

    expect(result.structuredContent).toEqual({
      status: "created",
      message: "Match saved.",
      group: groupRow,
      match: {
        id: MATCH_ID, date: "2026-11-14T18:00:00.000Z", court: null,
        team1: { players: [{ id: ANA, name: "Ana" }, { id: PABLO, name: "Pablo" }], setsWon: 2 },
        team2: { players: [{ id: LUCIA, name: "Lucía" }, { id: MARTA, name: "Marta" }], setsWon: 1 },
        sets: [{ team1: 6, team2: 4 }, { team1: 3, team2: 6 }, { team1: 7, team2: 5 }],
        winner: "team1",
        finished: true,
      },
      events: [
        { player: { id: ANA, name: "Ana" }, type: "ace", label: "Ace" },
        { player: { id: MARTA, name: "Marta" }, type: "salvada_top", label: "Salvada top" },
      ],
      url: `${ORIGIN}/matches/${MATCH_ID}`,
    });
  });

  it("lets the server date a match played just now", async () => {
    await callTool("create_match", valid);
    const request = JSON.parse(String(rpcCalls()[0][1]?.body)).p_request;
    expect(request).not.toHaveProperty("date");
    expect(request).not.toHaveProperty("idempotencyKey");
  });

  it.each([
    ["a player from outside the group", { team2: [LUCIA, GONE] }, /not players of Los del jueves: .*Use list_players/],
    ["the same player twice", { team2: [ANA, MARTA] }, /four different players/],
    ["a three-player team", { team1: [ANA, PABLO, LUCIA] }, /./],
    ["an unplayed set", { sets: [{ team1: 6, team2: 4 }, { team1: 0, team2: 0 }] }, /Set 2 has no score/],
    ["an impossible score", { sets: [{ team1: 100, team2: 4 }] }, /./],
    ["six sets", { sets: Array(6).fill({ team1: 6, team2: 4 }) }, /./],
    ["an event for a player outside the match", { events: [{ player_id: GONE, type: "ace" }] }, /four players/],
    ["a retired event type", { events: [{ player_id: ANA, type: "bola_fuera" }] }, /./],
    ["a date without a UTC offset", { played_at: "2026-11-14T19:00:00" }, /./],
    ["a player name instead of an ID", { team1: ["Ana", PABLO] }, /./],
    ["an idempotency key that is not a UUID", { idempotency_key: "ana-pablo-lucia-marta-6-4" }, /./],
  ])("never saves %s", async (_label, overrides, message) => {
    const result = await callTool("create_match", { ...valid, ...overrides });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(message);
    expect(rpcCalls()).toHaveLength(0);
  });

  it("never saves into a group the caller cannot see", async () => {
    const result = await callTool("create_match", { ...valid, group_id: "66666666-6666-4666-8666-666666666666" });
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(rpcCalls()).toHaveLength(0);
  });

  it("reports a retry that found the earlier match", async () => {
    createMatchAnswer = savedAs("duplicate", 3);
    const duplicate = await callTool("create_match", valid);
    expect(duplicate.structuredContent).toMatchObject({ status: "duplicate", url: `${ORIGIN}/matches/${MATCH_ID}` });
    expect(duplicate.structuredContent.message).toMatch(/recorded 3 min ago, so no new match was created/);

    createMatchAnswer = savedAs("replayed");
    const replayed = await callTool("create_match", { ...valid, idempotency_key: "0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f" });
    expect(replayed.structuredContent.status).toBe("replayed");
    expect(replayed.structuredContent.message).toMatch(/No new match was created/);
  });

  it.each([
    ["IDEMPOTENCY_KEY_REUSED", /already used for a different match/],
    ["PLAYER_NOT_IN_GROUP", /Use list_players/],
    ["INVALID_DATE", /time zone/],
    ["INVALID_SETS", /Set 1: scores/],
  ])("explains a %s refusal from the database", async (code, message) => {
    createMatchAnswer = () => ({ status: "rejected", code, message: "Set 1: scores must be whole numbers from 0 to 99." });
    const result = await callTool("create_match", valid);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(message);
    expect(result.content[0].text).toMatch(/Nothing was saved/);
  });

  it("treats a missing user in the database as a server error", async () => {
    createMatchAnswer = () => ({ status: "rejected", code: "AUTH_REQUIRED", message: "Sign in again." });
    const result = await callTool("create_match", valid);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/temporarily unavailable/);
  });

  it("refuses an unexpected database answer instead of reporting success", async () => {
    createMatchAnswer = () => ({ status: "created" });
    const result = await callTool("create_match", valid);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("get_match", () => {
  const args = { group_id: GROUP_ID, match_id: MATCH_ID };
  const rpcCalls = () => restCalls().filter(([input]) => String(input).includes("/rpc/get_match_detail"));

  it("returns the match with its event IDs and version, read as the caller", async () => {
    const token = await sign(claims());
    const result = await callTool("get_match", args, token);

    expect(result.isError).toBeFalsy();
    const [[, init]] = rpcCalls();
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    expect(JSON.parse(String(init?.body))).toEqual({ p_group_id: GROUP_ID, p_match_id: MATCH_ID });

    expect(result.structuredContent).toEqual({
      group: groupRow,
      match: {
        id: MATCH_ID, date: "2026-11-16T19:00:00.000Z", court: 4,
        team1: { players: [{ id: ANA, name: "Ana" }, { id: PABLO, name: "Pablo" }], setsWon: 2 },
        team2: { players: [{ id: LUCIA, name: "Lucía" }, { id: GONE, name: null }], setsWon: 1 },
        sets: [{ team1: 6, team2: 3 }, { team1: 4, team2: 6 }, { team1: 7, team2: 5 }],
        winner: "team1",
        finished: true,
      },
      events: [
        { id: EVENT_IDS[0], player: { id: ANA, name: "Ana" }, type: "ace", label: "Ace" },
        // Unknown types and deleted players still show, so they can be corrected.
        { id: EVENT_IDS[1], player: { id: GONE, name: null }, type: "old_event", label: "old_event" },
      ],
      version: 12,
      url: `${ORIGIN}/matches/${MATCH_ID}`,
    });
    expect(JSON.stringify(result.structuredContent)).not.toContain(USER_ID);
  });

  it("treats a match it cannot see as missing, without leaking whether it exists", async () => {
    matchDetailAnswer = () => ({ status: "rejected", code: "MATCH_NOT_FOUND", message: "Match not found in this group." });
    const result = await callTool("get_match", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Match not found in this group. Use list_matches/);
    expect(result.structuredContent).toBeUndefined();
  });

  it("treats another group as missing", async () => {
    const result = await callTool("get_match", { ...args, group_id: "66666666-6666-4666-8666-666666666666" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Group not found/);
  });

  it("validates IDs before touching the database", async () => {
    const result = await callTool("get_match", { ...args, match_id: "m3" });
    expect(result.isError).toBe(true);
    expect(restCalls()).toHaveLength(0);
  });

  it("treats a missing user in the database as a server error", async () => {
    matchDetailAnswer = () => ({ status: "rejected", code: "AUTH_REQUIRED", message: "Sign in to read matches." });
    const result = await callTool("get_match", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/temporarily unavailable/);
  });

  it("refuses an unexpected database answer", async () => {
    matchDetailAnswer = () => ({ ...foundMatch(), version: undefined });
    const result = await callTool("get_match", args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("add_match_events", () => {
  const KEY = "5f0c2a9e-3b7d-4c1e-8a6f-2d9b4e7c1a30";
  const args = {
    group_id: GROUP_ID,
    match_id: MATCH_ID,
    events: [{ player_id: ANA, type: "ace" }, { player_id: ANA, type: "ace" }],
    idempotency_key: KEY,
  };
  const rpcCalls = () => restCalls().filter(([input]) => String(input).includes("/rpc/add_match_events"));

  it("is an idempotent, non-destructive write", async () => {
    const { result } = await payload(await rpc(listTools, await sign(claims())));
    const tool = result.tools.find((t: { name: string }) => t.name === "add_match_events");
    expect(tool.annotations).toEqual({
      readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
    expect(tool.inputSchema.required.sort()).toEqual(["events", "group_id", "idempotency_key", "match_id"]);
  });

  it("adds through the add_match_events function as the caller", async () => {
    const token = await sign(claims());
    const result = await callTool("add_match_events", args, token);

    expect(result.isError).toBeFalsy();
    const [[, init]] = rpcCalls();
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      p_request: {
        groupId: GROUP_ID,
        matchId: MATCH_ID,
        events: [{ playerId: ANA, type: "ace" }, { playerId: ANA, type: "ace" }],
        idempotencyKey: KEY,
      },
    });

    const ace = (id: string) => ({ id, player: { id: ANA, name: "Ana" }, type: "ace", label: "Ace" });
    expect(result.structuredContent).toEqual({
      status: "added",
      message: "2 events added.",
      group: groupRow,
      match: {
        id: MATCH_ID, date: "2026-11-16T19:00:00.000Z", court: 4,
        team1: { players: [{ id: ANA, name: "Ana" }, { id: PABLO, name: "Pablo" }], setsWon: 2 },
        team2: { players: [{ id: LUCIA, name: "Lucía" }, { id: GONE, name: null }], setsWon: 1 },
        sets: [{ team1: 6, team2: 3 }, { team1: 4, team2: 6 }, { team1: 7, team2: 5 }],
        winner: "team1",
        finished: true,
      },
      added: [ace(ADDED_IDS[0]), ace(ADDED_IDS[1])],
      events: [
        ace(EVENT_IDS[0]),
        { id: EVENT_IDS[1], player: { id: GONE, name: null }, type: "old_event", label: "old_event" },
        ace(ADDED_IDS[0]),
        ace(ADDED_IDS[1]),
      ],
      version: 14,
      url: `${ORIGIN}/matches/${MATCH_ID}`,
    });
    expect(JSON.stringify(result.structuredContent)).not.toContain(USER_ID);
  });

  it("reports a retry that found the earlier call", async () => {
    addEventsAnswer = addedAs("replayed");
    const result = await callTool("add_match_events", args);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.status).toBe("replayed");
    expect(result.structuredContent.message).toMatch(/Nothing new was added/);
    expect(result.structuredContent.added.map((e: { id: string }) => e.id)).toEqual(ADDED_IDS);
  });

  it.each([
    ["no events", { events: [] }],
    ["51 events", { events: Array(51).fill({ player_id: ANA, type: "ace" }) }],
    ["a retired event type", { events: [{ player_id: ANA, type: "bola_fuera" }] }],
    ["an unknown event type", { events: [{ player_id: ANA, type: "smash" }] }],
    ["a player name instead of an ID", { events: [{ player_id: "Ana", type: "ace" }] }],
    ["a missing idempotency key", { idempotency_key: undefined }],
    ["an idempotency key that is not a UUID", { idempotency_key: "two-aces-for-ana" }],
    ["a match name instead of an ID", { match_id: "yesterday" }],
  ])("never saves %s", async (_label, overrides) => {
    const result = await callTool("add_match_events", { ...args, ...overrides });
    expect(result.isError).toBe(true);
    expect(rpcCalls()).toHaveLength(0);
  });

  it("never saves into a group the caller cannot see", async () => {
    const result = await callTool("add_match_events", { ...args, group_id: "66666666-6666-4666-8666-666666666666" });
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(rpcCalls()).toHaveLength(0);
  });

  it.each([
    ["MATCH_NOT_FOUND", /Match not found in this group. Use list_matches/],
    ["INVALID_EVENTS", /four players.*Use get_match/],
    ["IDEMPOTENCY_KEY_REUSED", /already used for a different request/],
    ["TOO_MANY_EVENTS", /at most 50 events; this one has 49/],
    ["BUSY", /same idempotency_key/],
  ])("explains a %s refusal from the database", async (code, message) => {
    addEventsAnswer = () => ({ status: "rejected", code, message: "A match can have at most 50 events; this one has 49." });
    const result = await callTool("add_match_events", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(message);
    expect(result.content[0].text).toMatch(/Nothing was saved/);
    expect(result.structuredContent).toBeUndefined();
  });

  it("treats a missing user in the database as a server error", async () => {
    addEventsAnswer = () => ({ status: "rejected", code: "AUTH_REQUIRED", message: "Sign in again." });
    const result = await callTool("add_match_events", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/temporarily unavailable/);
  });

  it("refuses an unexpected database answer instead of reporting success", async () => {
    addEventsAnswer = (request) => ({ ...(addedAs("added")(request) as object), addedEventIds: undefined });
    const result = await callTool("add_match_events", args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("remove_match_event", () => {
  const args = { group_id: GROUP_ID, match_id: MATCH_ID, event_id: EVENT_IDS[0], expected_version: 12 };
  const rpcCalls = () => restCalls().filter(([input]) => String(input).includes("/rpc/remove_match_event"));

  it("is a destructive, idempotent write that asks for confirmation", async () => {
    const { result } = await payload(await rpc(listTools, await sign(claims())));
    const tool = result.tools.find((t: { name: string }) => t.name === "remove_match_event");
    expect(tool.annotations).toEqual({
      readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false,
    });
    expect(tool.inputSchema.required.sort()).toEqual(["event_id", "expected_version", "group_id", "match_id"]);
    expect(tool.description).toMatch(/call only after they confirm/);
    expect(tool.description).toMatch(/version from that get_match/);
  });

  it("removes through the remove_match_event function as the caller", async () => {
    const token = await sign(claims());
    const result = await callTool("remove_match_event", args, token);

    expect(result.isError).toBeFalsy();
    const [[, init]] = rpcCalls();
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      p_request: { groupId: GROUP_ID, matchId: MATCH_ID, eventId: EVENT_IDS[0], expectedVersion: 12 },
    });

    expect(result.structuredContent).toEqual({
      status: "removed",
      message: "Event removed.",
      group: groupRow,
      match: {
        id: MATCH_ID, date: "2026-11-16T19:00:00.000Z", court: 4,
        team1: { players: [{ id: ANA, name: "Ana" }, { id: PABLO, name: "Pablo" }], setsWon: 2 },
        team2: { players: [{ id: LUCIA, name: "Lucía" }, { id: GONE, name: null }], setsWon: 1 },
        sets: [{ team1: 6, team2: 3 }, { team1: 4, team2: 6 }, { team1: 7, team2: 5 }],
        winner: "team1",
        finished: true,
      },
      removed: { id: EVENT_IDS[0], player: { id: ANA, name: "Ana" }, type: "ace", label: "Ace" },
      events: [{ id: EVENT_IDS[1], player: { id: GONE, name: null }, type: "old_event", label: "old_event" }],
      version: 13,
      url: `${ORIGIN}/matches/${MATCH_ID}`,
    });
    expect(JSON.stringify(result.structuredContent)).not.toContain(USER_ID);
  });

  it("removes a retired event type of a deleted player", async () => {
    const result = await callTool("remove_match_event", { ...args, event_id: EVENT_IDS[1] });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.removed).toEqual(
      { id: EVENT_IDS[1], player: { id: GONE, name: null }, type: "old_event", label: "old_event" });
  });

  it("reports a retry that found the event already removed", async () => {
    removeEventAnswer = removedAs("already_removed");
    const result = await callTool("remove_match_event", args);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.status).toBe("already_removed");
    expect(result.structuredContent.message).toMatch(/already been removed.*Nothing changed/);
    expect(result.structuredContent.removed.id).toBe(EVENT_IDS[0]);
  });

  it.each([
    ["an event name instead of an ID", { event_id: "ace" }],
    ["a missing version", { expected_version: undefined }],
    ["a negative version", { expected_version: -1 }],
    ["a fractional version", { expected_version: 12.5 }],
    ["a version as text", { expected_version: "12" }],
    ["a match name instead of an ID", { match_id: "yesterday" }],
  ])("never removes with %s", async (_label, overrides) => {
    const result = await callTool("remove_match_event", { ...args, ...overrides });
    expect(result.isError).toBe(true);
    expect(rpcCalls()).toHaveLength(0);
  });

  it("never removes from a group the caller cannot see", async () => {
    const result = await callTool("remove_match_event", { ...args, group_id: "66666666-6666-4666-8666-666666666666" });
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(rpcCalls()).toHaveLength(0);
  });

  it.each([
    ["MATCH_NOT_FOUND", /Match not found in this group. Use list_matches/],
    ["EVENT_NOT_FOUND", /Event not found in this match. Use get_match/],
    ["STALE_VERSION", /changed since you read it. Call get_match again/],
    ["BUSY", /Try again in a moment/],
    ["INVALID_REQUEST", /expectedVersion must be the version/],
  ])("explains a %s refusal from the database", async (code, message) => {
    removeEventAnswer = () => ({ status: "rejected", code, message: "expectedVersion must be the version from get_match." });
    const result = await callTool("remove_match_event", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(message);
    expect(result.content[0].text).toMatch(/Nothing was removed/);
    expect(result.structuredContent).toBeUndefined();
  });

  it("treats a missing user in the database as a server error", async () => {
    removeEventAnswer = () => ({ status: "rejected", code: "AUTH_REQUIRED", message: "Sign in again." });
    const result = await callTool("remove_match_event", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/temporarily unavailable/);
  });

  it("refuses an unexpected database answer instead of reporting success", async () => {
    removeEventAnswer = (request) => ({ ...(removedAs("removed")(request) as object), removedEvent: undefined });
    const result = await callTool("remove_match_event", args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("update_match", () => {
  const KEY = "0b7e4f2a-6c1d-4e8b-9a3f-5d2c7b1e9a40";
  const args = {
    group_id: GROUP_ID,
    match_id: MATCH_ID,
    expected_version: 12,
    patch: { sets: [{ team1: 6, team2: 4 }, { team1: 6, team2: 2 }] },
    idempotency_key: KEY,
  };
  const rpcCalls = () => restCalls().filter(([input]) => String(input).includes("/rpc/update_match"));
  const sentRequest = () => JSON.parse(String(rpcCalls()[0][1]?.body)).p_request;

  it("is an idempotent, destructive write that needs a version and a key", async () => {
    const { result } = await payload(await rpc(listTools, await sign(claims())));
    const tool = result.tools.find((t: { name: string }) => t.name === "update_match");
    expect(tool.annotations).toEqual({
      readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false,
    });
    expect(tool.inputSchema.required.sort()).toEqual(["expected_version", "group_id", "idempotency_key", "match_id", "patch"]);
  });

  it("sends only the corrected fields to the update_match function, as the caller", async () => {
    const token = await sign(claims());
    const result = await callTool("update_match", args, token);

    expect(result.isError).toBeFalsy();
    const [[, init]] = rpcCalls();
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      p_request: {
        groupId: GROUP_ID,
        matchId: MATCH_ID,
        expectedVersion: 12,
        patch: { sets: [{ team1Score: 6, team2Score: 4 }, { team1Score: 6, team2Score: 2 }] },
        idempotencyKey: KEY,
      },
    });

    expect(result.structuredContent).toEqual({
      status: "updated",
      message: "Match corrected: sets changed.",
      changed: ["sets"],
      group: groupRow,
      match: {
        id: MATCH_ID, date: "2026-11-16T19:00:00.000Z", court: 4,
        team1: { players: [{ id: ANA, name: "Ana" }, { id: PABLO, name: "Pablo" }], setsWon: 2 },
        team2: { players: [{ id: LUCIA, name: "Lucía" }, { id: GONE, name: null }], setsWon: 0 },
        sets: [{ team1: 6, team2: 4 }, { team1: 6, team2: 2 }],
        winner: "team1",
        finished: true,
      },
      events: [
        { id: EVENT_IDS[0], player: { id: ANA, name: "Ana" }, type: "ace", label: "Ace" },
        { id: EVENT_IDS[1], player: { id: GONE, name: null }, type: "old_event", label: "old_event" },
      ],
      version: 13,
      url: `${ORIGIN}/matches/${MATCH_ID}`,
    });
    expect(JSON.stringify(result.structuredContent)).not.toContain(USER_ID);
  });

  it("sends teams, date and a cleared court in the database's vocabulary", async () => {
    updateMatchAnswer = updatedAs("updated", ["team2", "date", "courtNumber"]);
    const result = await callTool("update_match", {
      ...args,
      patch: { team1: [ANA, PABLO], team2: [LUCIA, MARTA], played_at: "2026-11-15T20:00:00+01:00", court: null },
    });
    expect(result.isError).toBeFalsy();
    expect(sentRequest().patch).toEqual({
      team1: [ANA, PABLO], team2: [LUCIA, MARTA], date: "2026-11-15T19:00:00.000Z", courtNumber: null,
    });
    expect(result.structuredContent.changed).toEqual(["team2", "played_at", "court"]);
    expect(result.structuredContent.message).toBe("Match corrected: team2, played_at and court changed.");
    expect(result.structuredContent.match.court).toBeNull();
  });

  it.each([
    ["unchanged", [], /already had these values/],
    ["replayed", ["sets"], /already saved by an earlier call/],
  ])("reports a %s correction", async (status, changed, message) => {
    updateMatchAnswer = updatedAs(status, changed);
    const result = await callTool("update_match", args);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.status).toBe(status);
    expect(result.structuredContent.message).toMatch(message);
  });

  it.each([
    ["an empty patch", { patch: {} }],
    ["one team without the other", { patch: { team1: [ANA, MARTA] } }],
    ["a player on both teams", { patch: { team1: [ANA, PABLO], team2: [PABLO, MARTA] } }],
    ["a player name instead of an ID", { patch: { team1: ["Ana", PABLO], team2: [LUCIA, MARTA] } }],
    ["no sets", { patch: { sets: [] } }],
    ["an unplayed set", { patch: { sets: [{ team1: 6, team2: 4 }, { team1: 0, team2: 0 }] } }],
    ["a date without a UTC offset", { patch: { played_at: "2026-11-15T20:00:00" } }],
    ["court 0", { patch: { court: 0 } }],
    ["an unknown field next to a valid one", { patch: { court: 3, events: [] } }],
    ["a missing version", { expected_version: undefined }],
    ["a missing idempotency key", { idempotency_key: undefined }],
    ["an idempotency key that is not a UUID", { idempotency_key: "fix-score" }],
  ])("never saves %s", async (_label, overrides) => {
    const result = await callTool("update_match", { ...args, ...overrides });
    expect(result.isError).toBe(true);
    expect(rpcCalls()).toHaveLength(0);
  });

  it("never saves into a group the caller cannot see", async () => {
    const result = await callTool("update_match", { ...args, group_id: "66666666-6666-4666-8666-666666666666" });
    expect(result.content[0].text).toMatch(/Group not found/);
    expect(rpcCalls()).toHaveLength(0);
  });

  it.each([
    ["MATCH_NOT_FOUND", {}, /Match not found in this group. Use list_matches/],
    ["STALE_VERSION", { version: 15 }, /changed since it was read \(it is now at version 15\).*get_match.*new idempotency_key/],
    ["PLAYER_HAS_EVENTS", { playerIds: [LUCIA] }, /would leave the match but still have events in it: Lucía/],
    ["INVALID_DATE", {}, /within the last year/],
    ["IDEMPOTENCY_KEY_REUSED", {}, /already used for a different request/],
    ["BUSY", {}, /same idempotency_key/],
    ["INVALID_SETS", {}, /Set 1 has no score/],
  ])("explains a %s refusal from the database", async (code, extra, message) => {
    updateMatchAnswer = () => ({ status: "rejected", code, message: "Set 1 has no score.", ...extra });
    const result = await callTool("update_match", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(message);
    expect(result.content[0].text).toMatch(/Nothing was saved/);
    expect(result.structuredContent).toBeUndefined();
  });

  it("treats a missing user in the database as a server error", async () => {
    updateMatchAnswer = () => ({ status: "rejected", code: "AUTH_REQUIRED", message: "Sign in again." });
    const result = await callTool("update_match", args);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/temporarily unavailable/);
  });

  it("refuses an unexpected database answer instead of reporting success", async () => {
    updateMatchAnswer = (request) => ({ ...(updatedAs("updated", ["sets"])(request) as object), changed: undefined });
    const result = await callTool("update_match", args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("rate limiting", () => {
  const OTHER_USER = "55555555-5555-4555-8555-555555555555";
  /** Reads the body, so a streamed tool call has finished before the next step. */
  const callList = async (token: string) => {
    const response = await rpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_groups", arguments: {} } }, token);
    const body = await response.text();
    return { status: response.status, headers: response.headers, json: () => JSON.parse(body) };
  };

  beforeEach(() => {
    vi.stubEnv("MCP_RATE_LIMIT_PER_CLIENT", "3");
    vi.stubEnv("MCP_RATE_LIMIT_PER_USER", "5");
  });

  it("runs requests under the limit, counting each one as the caller", async () => {
    const token = await sign(claims());
    for (let i = 0; i < 3; i++) expect((await callList(token)).status).toBe(200);
    expect(rateLimitCalls()).toHaveLength(3);
    const [, init] = rateLimitCalls()[0];
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
  });

  it("answers 429 with Retry-After over the limit, without running the tool", async () => {
    const token = await sign(claims());
    for (let i = 0; i < 3; i++) await callList(token);
    const toolCalls = restCalls().length;

    const response = await callList(token);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("access-control-expose-headers")).toContain("Retry-After");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.json()).toMatchObject({
      jsonrpc: "2.0", error: { code: -32029, message: expect.stringContaining("42 seconds"), data: { retryAfter: 42 } },
    });
    expect(restCalls()).toHaveLength(toolCalls);
  });

  it("gives two users separate budgets", async () => {
    const first = await sign(claims());
    for (let i = 0; i < 3; i++) await callList(first);
    expect((await callList(first)).status).toBe(429);
    expect((await callList(await sign(claims({ sub: OTHER_USER })))).status).toBe(200);
  });

  it("gives each client of a user its own budget, under a shared user ceiling", async () => {
    const chatgpt = await sign(claims());
    const claude = await sign(claims({ client_id: "other-client" }));
    for (let i = 0; i < 3; i++) await callList(chatgpt);
    expect((await callList(chatgpt)).status).toBe(429);
    // The user total is now 4 of 5: the second client gets one request in.
    expect((await callList(claude)).status).toBe(200);
    expect((await callList(claude)).status).toBe(429);
  });

  it("only counts verified callers", async () => {
    expect((await rpc(listTools, await sign(claims(), foreignKey))).status).toBe(401);
    expect(rateLimitCalls()).toHaveLength(0);
  });

  it("lets requests through when the counter is unavailable", async () => {
    stubSupabase((url) =>
      url.pathname === "/rest/v1/rpc/hit_mcp_rate_limit" ? new Response("down", { status: 503 }) : undefined);
    expect((await callList(await sign(claims()))).status).toBe(200);
  });

  it.each([["0"], ["-1"], ["many"], [""]])("falls back to the default limits for %j", async (value) => {
    vi.stubEnv("MCP_RATE_LIMIT_PER_CLIENT", value);
    vi.stubEnv("MCP_RATE_LIMIT_PER_USER", value);
    const { getMcpRateLimits, DEFAULT_CLIENT_LIMIT, DEFAULT_USER_LIMIT } = await import("./rate-limit");
    expect(getMcpRateLimits()).toEqual({ perClient: DEFAULT_CLIENT_LIMIT, perUser: DEFAULT_USER_LIMIT });
  });
});

describe("protected resource metadata", () => {
  const get = (path: string, resource?: string[]) =>
    metadata(new Request(`${ORIGIN}${path}`), { params: Promise.resolve({ resource }) });

  it("points MCP clients at Supabase Auth", async () => {
    for (const response of [
      await get("/.well-known/oauth-protected-resource/api/mcp", ["api", "mcp"]),
      await get("/.well-known/oauth-protected-resource"),
    ]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        resource: `${ORIGIN}/api/mcp`,
        authorization_servers: [ISSUER],
        bearer_methods_supported: ["header"],
      });
    }
  });

  it("only describes the MCP resource", async () => {
    expect((await get("/.well-known/oauth-protected-resource/api/score", ["api", "score"])).status).toBe(404);
  });

  it("derives the resource from the deployment when no canonical URL is set", async () => {
    vi.stubEnv("MCP_RESOURCE_URL", "");
    const response = await metadata(new Request("https://preview-123.vercel.app/.well-known/oauth-protected-resource"),
      { params: Promise.resolve({}) });
    expect((await response.json()).resource).toBe("https://preview-123.vercel.app/api/mcp");
  });

  it("requires the canonical URL in production instead of trusting the request", async () => {
    vi.stubEnv("MCP_RESOURCE_URL", "");
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await rpc(listTools, await sign(claims()))).status).toBe(500);
    await expect(get("/.well-known/oauth-protected-resource")).rejects.toThrow("MCP_RESOURCE_URL");
  });

  it("refuses a misconfigured canonical URL", async () => {
    vi.stubEnv("MCP_RESOURCE_URL", "http://padelaso.com/api/mcp");
    expect((await rpc(listTools, await sign(claims()))).status).toBe(500);
  });
});


describe("MCP tool audit", () => {
  function entry(outcome: string, tool: string) {
    expect(console.info).toHaveBeenCalledTimes(1);
    const value = JSON.parse(vi.mocked(console.info).mock.calls[0][0]);
    expect(value).toEqual({ event: "mcp-tool-call", userId: USER_ID, clientId: CLIENT_ID,
      tool, outcome, durationMs: expect.any(Number) });
    expect(value.durationMs).toBeGreaterThanOrEqual(0);
    return value;
  }

  it("logs only identity, tool, outcome and duration on success", async () => {
    await callTool("list_players", { group_id: GROUP_ID, name: "Ana" });
    entry("ok", "list_players");
    expect(captureException).not.toHaveBeenCalled();
  });

  it("logs expected denials without Sentry or input data", async () => {
    await callTool("list_players", { group_id: "66666666-6666-4666-8666-666666666666", name: "private-name" });
    entry("denied", "list_players");
    expect(captureException).not.toHaveBeenCalled();
  });

  it("audits invalid arguments as denied", async () => {
    await callTool("list_players", { group_id: "invalid" });
    entry("denied", "list_players");
    expect(captureException).not.toHaveBeenCalled();
  });

  it("audits malformed wire parameters as denied", async () => {
    await rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_players", arguments: "invalid" } }, await sign(claims()));
    entry("denied", "list_players");
    expect(captureException).not.toHaveBeenCalled();
  });

  it("audits unknown tools without logging their arbitrary names", async () => {
    await rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "private-name", arguments: {} } }, await sign(claims()));
    entry("denied", "unknown");
    expect(captureException).not.toHaveBeenCalled();
  });

  it("reports output validation failures as errors", async () => {
    stubSupabase((url) => url.pathname === "/rest/v1/groups" ? Response.json([{ id: GROUP_ID, name: null, emoji: "x" }]) : undefined);
    await callTool("list_groups", {});
    entry("error", "list_groups");
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("reports unexpected failures without raw error payloads", async () => {
    stubSupabase((url) => url.pathname === "/rest/v1/groups"
      ? Response.json({ message: "private-database-payload" }, { status: 500 }) : undefined);
    await callTool("list_groups", {});
    entry("error", "list_groups");
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(expect.objectContaining({ message: "MCP tool failed" }),
      expect.objectContaining({ tags: { operation: "mcp-tool", tool: "list_groups", client: CLIENT_ID } }));
    expect(JSON.stringify(captureException.mock.calls)).not.toContain("private-database-payload");
  });
});

describe("Spanish output (MAR-318)", () => {
  // Generated before the domain stopped returning Spanish sentences: the raw
  // text built from domain copy must stay byte-identical.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  async function text(name: string, args: Record<string, unknown>) {
    const result = await callTool(name, { group_id: GROUP_ID, ...args });
    expect(result.isError).toBeFalsy();
    return result.content[0].text;
  }

  it("keeps the recordable event list in the tool descriptions byte for byte", async () => {
    const { result } = await payload(await rpc(listTools, await sign(claims())));
    const lists = new Set(JSON.stringify(result.tools).match(/Types: [^"]*/g));
    expect([...lists]).toHaveLength(1);
    await expect([...lists][0]).toMatchFileSnapshot("__snapshots__/spanish-output/recordable-events.txt");
  });

  it("keeps every tool answer byte for byte", async () => {
    const answers = {
      currentSeason: await text("get_season_standings", {}),
      pastSeason: await text("get_season_standings", { season: "2026-Q3" }),
      elo: await text("get_elo_ratings", {}),
      player: await text("get_player_stats", { player_id: ANA }),
      groupStats: await text("get_group_stats", {}),
      match: await text("get_match", { match_id: MATCH_ID }),
      created: await text("create_match", {
        team1: [ANA, PABLO], team2: [LUCIA, MARTA], sets: [{ team1: 6, team2: 4 }],
        events: [{ player_id: ANA, type: "ace" }, { player_id: MARTA, type: "salvada_top" }],
        idempotency_key: "c4d1a9a0-0000-4000-8000-000000000001",
      }),
      added: await text("add_match_events", {
        match_id: MATCH_ID, events: [{ player_id: ANA, type: "remate" }],
        idempotency_key: "c4d1a9a0-0000-4000-8000-000000000002",
      }),
    };
    for (const [name, answer] of Object.entries(answers)) {
      await expect(answer).toMatchFileSnapshot(`__snapshots__/spanish-output/${name}.txt`);
    }
  });
});

describe("the caller's language (MAR-323)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  async function seasonLabels(acceptLanguage?: string) {
    const result = await callTool("get_season_standings", { group_id: GROUP_ID }, undefined,
      acceptLanguage ? { "Accept-Language": acceptLanguage } : {});
    expect(result.isError).toBeFalsy();
    const { season } = result.structuredContent;
    return { name: season.name, statusLabel: season.statusLabel };
  }

  it("writes labels in the assistant client's language", async () => {
    expect(await seasonLabels("en-GB,en;q=0.9")).toEqual({ name: "Q4 2026 season", statusLabel: "Active" });
  });

  it("writes labels in the user's saved language, whatever the client asks for", async () => {
    preferenceRows = [{ locale: "en" }];
    expect(await seasonLabels()).toEqual({ name: "Q4 2026 season", statusLabel: "Active" });
    preferenceRows = [{ locale: "es" }];
    expect(await seasonLabels("en-GB,en;q=0.9")).toEqual({ name: "Temporada T4 2026", statusLabel: "En curso" });
  });

  it("reads the setting with the caller's own token", async () => {
    const token = await sign(claims());
    await callTool("get_season_standings", { group_id: GROUP_ID }, token);
    const reads = database.mock.calls.filter(([input]) => String(input).includes("/rest/v1/user_preferences"));
    expect(reads).toHaveLength(1);
    expect(new Headers(reads[0][1]?.headers).get("authorization")).toBe(`Bearer ${token}`);
  });

  it("falls back to the client's language when the setting can't be read", async () => {
    // supabase-js retries GET 503s; Retry-After: 0 skips the backoff so the
    // fallback still happens inside the test timeout.
    stubSupabase((url) => url.pathname === "/rest/v1/user_preferences"
      ? Response.json({ message: "unavailable" }, { status: 503, headers: { "Retry-After": "0" } })
      : undefined);
    expect(await seasonLabels("en")).toEqual({ name: "Q4 2026 season", statusLabel: "Active" });
    expect(captureException).toHaveBeenCalledWith(expect.anything(), { tags: { operation: "mcp-locale" } });
  });

  it("writes Spanish without a supported language, as before", async () => {
    const spanish = { name: "Temporada T4 2026", statusLabel: "En curso" };
    expect(await seasonLabels()).toEqual(spanish);
    expect(await seasonLabels("*")).toEqual(spanish);
    expect(await seasonLabels("fr-FR")).toEqual(spanish);
    expect(await seasonLabels("es-ES,en;q=0.5")).toEqual(spanish);
  });

  it("keeps codes, IDs and field names whatever the language", async () => {
    const shape = (result: { structuredContent: Record<string, unknown> }) =>
      JSON.stringify(result.structuredContent, (key, value) => (typeof value === "string" ? typeof value : value));
    const english = await callTool("get_season_standings", { group_id: GROUP_ID }, undefined, { "Accept-Language": "en" });
    const spanish = await callTool("get_season_standings", { group_id: GROUP_ID });
    expect(shape(english)).toBe(shape(spanish));
    expect(english.structuredContent.season.id).toBe(spanish.structuredContent.season.id);
    expect(english.structuredContent.season.status).toBe(spanish.structuredContent.season.status);
  });
});
