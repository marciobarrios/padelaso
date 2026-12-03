import * as Sentry from "@sentry/nextjs";
import type { Locale } from "@padelaso/i18n";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import { shortcutFailure, shortcutLanguage } from "./_language";

export interface VerifiedToken {
  token: string;
  createdBy: string;
  currentMatchId: string | null;
  rateLimited: boolean;
}

const REQUESTS_PER_MINUTE = 120;

interface AuthorizedTokenRow {
  created_by: string;
  current_match_id: string | null;
  rate_limited: boolean;
}

export async function verifyTokenAndGetMatch(
  token: string | null
): Promise<VerifiedToken | null> {
  if (!token) return null;
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .rpc("authorize_score_token", {
      p_token: token,
      p_rate_limit: REQUESTS_PER_MINUTE,
      p_window_seconds: 60,
    })
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as AuthorizedTokenRow;
  return {
    token,
    createdBy: row.created_by,
    currentMatchId: row.current_match_id,
    rateLimited: row.rate_limited,
  };
}

export function extractToken(request: Request): string | null {
  const url = new URL(request.url);
  const q = url.searchParams.get("token");
  if (q) return q;
  const auth = request.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}

export interface ActiveMatchAuth {
  verified: VerifiedToken;
  matchId: string;
  /** The language of this request's `spoken` replies, read on first use. */
  language: () => Promise<Locale>;
}

export async function requireActiveMatch(
  request: Request
): Promise<ActiveMatchAuth | Response> {
  const token = extractToken(request);
  let verified: VerifiedToken | null;
  try {
    verified = await verifyTokenAndGetMatch(token);
  } catch (error) {
    console.error("[shortcut token authorization]", error);
    Sentry.captureException(error, { tags: { operation: "shortcut-token-authorization" } });
    return shortcutFailure(shortcutLanguage(request, null), 503, "Token authorization unavailable", "unavailable");
  }
  if (!verified) {
    return shortcutFailure(shortcutLanguage(request, null), 401, "Invalid token", "invalidToken");
  }
  if (verified.rateLimited) {
    // The phone's languages only: an over-limit client costs no database read.
    return shortcutFailure(shortcutLanguage(request, null), 429, "Rate limit exceeded", "rateLimited", {
      headers: { "Retry-After": "60" },
    });
  }
  const language = shortcutLanguage(request, verified.createdBy);
  if (!verified.currentMatchId) {
    return shortcutFailure(language, 409, "No hay partido activo", "noActiveMatch");
  }
  return { verified, matchId: verified.currentMatchId, language };
}
