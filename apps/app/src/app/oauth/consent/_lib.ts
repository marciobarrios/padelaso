/** Supabase issues 32 alphanumeric characters; accept a safe superset. */
const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{16,128}$/;

export function parseAuthorizationId(value: unknown): string | null {
  return typeof value === "string" && AUTHORIZATION_ID.test(value) ? value : null;
}

export function consentPath(authorizationId: string) {
  return `/oauth/consent?authorization_id=${authorizationId}`;
}

export function loginPath(authorizationId: string) {
  return `/login?redirectTo=${encodeURIComponent(consentPath(authorizationId))}`;
}

const SCRIPT_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:"]);

/**
 * Supabase builds the redirect from the client's registered redirect URI. It is
 * still checked, since native clients may register custom schemes.
 */
export function isSafeClientRedirect(url: string): boolean {
  try {
    return !SCRIPT_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/**
 * The requested scopes, each once, in order. The consent page names the ones
 * Supabase supports (`oauth.scopes` in the messages) and shows others as-is.
 */
export function requestedScopes(scope: string | undefined): string[] {
  const scopes = (scope ?? "").split(" ").filter(Boolean);
  return [...new Set(scopes)];
}
