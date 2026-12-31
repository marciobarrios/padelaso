import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { PostHog, instrument, withMcpSessionHeader } from "@posthog/mcp";
import { bearerAuthChallengeResponse, OAuthError, type AuthInfo, type McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { verifyMcpAccessToken } from "./auth";
import { getMcpConfig, RESOURCE_METADATA_PATH } from "./config";
import { auditMcpRequest, toolAudit } from "./audit";
import { checkMcpRateLimit, rateLimitedResponse } from "./rate-limit";
import { posthogMcpPrivacy } from "./posthog-privacy";
import { registerTools } from "./tools";

const INSTRUCTIONS =
  "Padelaso tracks padel matches among groups of friends. Start with list_groups, " +
  "resolve player names with list_players, then use list_matches or get_player_stats. " +
  "get_match shows one match with its events and their IDs. " +
  "Use get_season_standings for a quarter's season points table and awards, and get_elo_ratings for Elo ratings; " +
  "season points and the Elo rating are different numbers, so say which one you mean; " +
  "the Elo rating is the group's ranking of playing level, and win rates are records, not rankings. " +
  "To record a finished match, resolve all four players to IDs (ask when a name is ambiguous or unknown), " +
  "confirm the teams, set scores and date with the user, then call create_match once. " +
  "To add highlights to a recorded match, find it with list_matches and get_match, confirm the match and " +
  "the events with the user, then call add_match_events once. " +
  "To remove one mistaken event, read the match with get_match, restate the match and that event to the user, " +
  "and only after they confirm call remove_match_event with the event ID and the version from that read. " +
  "To correct a recorded match's teams, score, date or court, read it with get_match, confirm the old and new " +
  "values with the user, then call update_match once with its version and only the fields that change. " +
  "You only see groups the signed-in user belongs to. Only remove_match_event removes data, one event at a time; " +
  "no tool deletes matches, players or groups.";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

/**
 * Server-side PostHog client for MCP analytics, created once at module scope.
 * A missing token must never stop the server from booting, so it only warns.
 */
const posthog = posthogToken
  ? new PostHog(posthogToken, {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
      enableExceptionAutocapture: false,
    })
  : null;
if (!posthog) console.warn("PostHog MCP analytics disabled: NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is not set");

/**
 * Stateless: every request builds a fresh server, so there is no session store
 * or affinity. Tools read the verified token from the request context.
 * The session header, added on `initialize`, gives calls on 2025-11-25 one `$session_id`.
 */
const createServer = (setUp: (server: McpServer) => void) => withMcpSessionHeader(createMcpHandler(setUp, {
  serverInfo: { name: "padelaso", version: "1.0.0" },
  instructions: INSTRUCTIONS,
  // Announced here because the handshake server registers no tools.
  capabilities: { tools: { listChanged: true } },
  // Serverless functions cannot hold subscription streams open.
  maxSubscriptions: 0,
}));

const mcp = createServer((server) => {
  // Only tool calls are reported (posthogMcpPrivacy), and `toolAudit` is set only for them.
  if (posthog && toolAudit.getStore()) {
    instrument(server, posthog, posthogMcpPrivacy);
  }
  registerTools(server);
});

/**
 * Assistants connect far more than they call tools. These messages never read
 * the tools, so they skip the CPU of building them.
 */
const handshake = createServer(() => {});
const HANDSHAKE_METHODS = new Set<unknown>(["initialize", "notifications/initialized", "ping",
  "resources/list", "resources/templates/list", "prompts/list"]);

/**
 * Runs after the token is verified, so budgets are per verified user and
 * client. Over the limit, the request is answered here and never reaches a tool.
 */
async function rateLimited(request: Request & { auth?: AuthInfo }, method?: unknown): Promise<Response> {
  const retryAfter = request.auth ? await checkMcpRateLimit(request.auth) : null;
  if (retryAfter !== null) return rateLimitedResponse(retryAfter);
  return HANDSHAKE_METHODS.has(method) ? handshake(request) : mcp(request);
}

/** Sends queued analytics events once the response is done; serverless functions may freeze after it. */
function flushAnalytics() {
  if (!posthog) return;
  const flush = () => posthog.flush().catch(() => {});
  try {
    after(flush);
  } catch {
    // Outside a request scope (e.g. tests) there is nothing to defer to.
    void flush();
  }
}

/**
 * Bearer tokens only, never cookies, so any origin may call the endpoint;
 * browser-based clients such as the MCP Inspector need these headers.
 */
export const MCP_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Retry-After, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
} as const;

function withHeaders(response: Response, headers: Record<string, string>) {
  const merged = new Headers(response.headers);
  for (const [name, value] of Object.entries(headers)) merged.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  let response: Response;
  try {
    const config = getMcpConfig(request);
    const resourceUrl = new URL(config.resource).origin;
    const authenticated = withMcpAuth(async (req: Request & { auth?: AuthInfo }) => {
      try {
        return await auditMcpRequest(req, req.auth, rateLimited);
      } catch (error) {
        // A token refused after verification, e.g. of a deleted account (MAR-432).
        // withMcpAuth doesn't await its handler, so it can't answer this itself.
        if (OAuthError.isInstance(error)) {
          return bearerAuthChallengeResponse(error, { resourceMetadataUrl: `${resourceUrl}${RESOURCE_METADATA_PATH}` });
        }
        throw error;
      }
    }, (_req, token) => verifyMcpAccessToken(token, config), {
      required: true,
      resourceUrl,
      resourceMetadataPath: RESOURCE_METADATA_PATH,
    });
    response = await authenticated(request);
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "mcp-request" } });
    response = Response.json({ error: "server_error", error_description: "MCP server unavailable" }, { status: 500 });
  }
  flushAnalytics();
  return withHeaders(response, { ...MCP_CORS_HEADERS, "Cache-Control": "no-store" });
}

export function mcpPreflight(): Response {
  return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
}
