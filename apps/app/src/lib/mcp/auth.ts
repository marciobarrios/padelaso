import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";
import { OAuthError, OAuthErrorCode, type AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createAnonSupabaseClient } from "@/lib/supabase-user";
import { isAllowedMcpClient, type McpConfig } from "./config";
import { canUseMcpClient } from "./client-admission";

export interface McpUser {
  userId: string;
}

const claimsSchema = z.object({
  iss: z.string(),
  sub: z.uuid(),
  aud: z.union([z.string(), z.array(z.string())]),
  role: z.string(),
  exp: z.number(),
  // Supabase adds client_id only to tokens its OAuth server issues. Ordinary
  // app sessions (web, native) lack it, so this rejects them.
  client_id: z.string().min(1).optional(),
  scope: z.string().optional(),
  is_anonymous: z.boolean().optional(),
});

const invalid = (description: string) => new OAuthError(OAuthErrorCode.InvalidToken, description);
const forbidden = (description: string) => new OAuthError(OAuthErrorCode.InsufficientScope, description);

function isUpstreamFailure(error: AuthError) {
  return isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500;
}

/** The payload as the bearer presents it. Unverified, so only good for refusing early. */
function unverifiedPayload(token: string): unknown {
  const parts = token.split(".");
  if (parts.length !== 3) throw invalid("The access token is invalid or expired");
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw invalid("The access token is invalid or expired");
  }
}

/** The claim checks that need no key: issuer, audience, role, expiry and OAuth client. */
function checkClaims(payload: unknown, config: McpConfig) {
  const parsed = claimsSchema.safeParse(payload);
  if (!parsed.success) throw invalid("The access token is missing required claims");
  const claims = parsed.data;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];

  if (claims.iss !== config.issuer) throw invalid("The access token was issued by another server");
  if (!audiences.includes("authenticated") || claims.role !== "authenticated" || claims.is_anonymous) {
    throw invalid("The access token does not belong to a signed-in user");
  }
  if (claims.exp <= Date.now() / 1000) throw invalid("The access token has expired");
  if (!claims.client_id) throw invalid("An OAuth access token is required");
  // 403, not 401: signing in again with the same client cannot fix this.
  if (process.env.MCP_SELF_SERVICE_ENABLED !== "true" && !isAllowedMcpClient(claims.client_id)) throw forbidden("MCP access is not enabled for this client");
  return { ...claims, client_id: claims.client_id };
}

const ADMISSION_TTL_MS = 60_000;
const MAX_CACHED_ADMISSIONS = 100;
/** When each self-service client's last successful registry lookup stops counting. */
const admittedUntil = new Map<string, number>();

/**
 * `canUseMcpClient`, remembering a self-service client's admission for a minute:
 * an assistant sends requests in bursts, and each lookup is an admin API call.
 * Refusals and errors are never remembered, and both env switches are read every time.
 */
async function canUseMcpClientCached(clientId: string): Promise<boolean> {
  const remembers = process.env.MCP_SELF_SERVICE_ENABLED === "true" && !isAllowedMcpClient(clientId);
  if (!remembers) return canUseMcpClient(clientId);

  const now = Date.now();
  if ((admittedUntil.get(clientId) ?? 0) > now) return true;
  const allowed = await canUseMcpClient(clientId);
  if (allowed) {
    // Anyone can register clients, so cap the map. Clearing it only costs lookups.
    if (admittedUntil.size >= MAX_CACHED_ADMISSIONS) admittedUntil.clear();
    // Counted from before the lookup, so a slow answer can't stretch the minute.
    admittedUntil.set(clientId, now + ADMISSION_TTL_MS);
  }
  return allowed;
}

/**
 * Verifies a Supabase OAuth access token for the MCP resource.
 *
 * `getClaims` checks the signature against the project's JWKS (cached per
 * process) for asymmetric keys, and asks Supabase Auth for symmetric keys, then
 * checks expiry. This adds the issuer, audience and role checks, and requires a
 * client admitted by the shared manual/self-service policy.
 *
 * Throws `invalid_token` (401) when the token is unusable here, and
 * `insufficient_scope` (403) when it is valid but the client has
 * no MCP access.
 */
export async function verifyMcpAccessToken(token: string | undefined, config: McpConfig): Promise<AuthInfo | undefined> {
  if (!token) return undefined;

  // Anyone can send a token, and for an unknown key or an HS256 token getClaims
  // calls Supabase Auth. Refuse tokens that could never pass before that call.
  checkClaims(unverifiedPayload(token), config);

  let payload: unknown;
  try {
    const { data, error } = await createAnonSupabaseClient().auth.getClaims(token);
    if (error) {
      if (isUpstreamFailure(error)) {
        throw new OAuthError(OAuthErrorCode.ServerError, "Token verification is temporarily unavailable");
      }
      throw invalid("The access token is invalid or expired");
    }
    payload = data?.claims;
  } catch (error) {
    if (error instanceof OAuthError) throw error;
    // getClaims throws plain errors for expired or malformed tokens.
    throw invalid("The access token is invalid or expired");
  }

  // Only the verified claims are trusted from here on.
  const claims = checkClaims(payload, config);
  let allowed: boolean;
  try {
    // Never spend an admin API call on a client_id from an unverified token.
    allowed = await canUseMcpClientCached(claims.client_id);
  } catch {
    throw new OAuthError(OAuthErrorCode.ServerError, "Client verification is temporarily unavailable");
  }
  if (!allowed) throw forbidden("MCP access is not enabled for this client");

  return {
    token,
    clientId: claims.client_id,
    scopes: claims.scope?.split(" ").filter(Boolean) ?? [],
    expiresAt: claims.exp,
    resource: new URL(config.resource),
    extra: { userId: claims.sub } satisfies McpUser,
  };
}

/** The verified user behind a tool call; `withMcpAuth` guarantees it exists. */
export function mcpUserFrom(authInfo: AuthInfo | undefined): McpUser & { token: string; appOrigin: string } {
  const userId = authInfo?.extra?.userId;
  if (!authInfo?.resource || typeof userId !== "string") throw new Error("Unauthenticated MCP tool call");
  // The MCP server lives in the product app, so links share the resource's origin.
  return { userId, token: authInfo.token, appOrigin: authInfo.resource.origin };
}
