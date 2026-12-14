import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { logToPostHog } from "@/lib/posthog-logs";
import { isSafeInternalPath } from "@/lib/safe-redirect";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  const oauthError =
    searchParams.get("error_description") ?? searchParams.get("error");
  const safeNext = isSafeInternalPath(next) ? next : "/";

  if (oauthError) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(oauthError)}`, origin)
    );
  }

  // Construct the redirect response up front so the cookie adapter has a
  // concrete response object to write Set-Cookie headers onto. Writes via
  // next/headers' cookies() are not reliably carried over to a freshly
  // constructed NextResponse.redirect across Next.js versions.
  const response = NextResponse.redirect(new URL(safeNext, origin));

  if (code) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
      {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (cookiesToSet) => {
            for (const { name, value, options } of cookiesToSet) {
              response.cookies.set(name, value, options);
            }
          },
        },
      }
    );
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      logToPostHog(
        "Auth callback code exchange failed",
        { endpoint: "/auth/callback", errorStatus: error.status ?? 0 },
        "warn",
      );
      return NextResponse.redirect(
        new URL(`/login?error=${encodeURIComponent(error.message)}`, origin)
      );
    }
    logToPostHog("Auth callback signed a user in", { endpoint: "/auth/callback" });
  }

  return response;
}
