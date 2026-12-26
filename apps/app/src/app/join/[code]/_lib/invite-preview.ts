import { cache } from "react";
import { headers } from "next/headers";
import { getGroupInvitePreview, getPlayerInvite, type GroupInvitePreview, type PlayerInvite } from "@padelaso/data/queries";
import { inviteCodeFailure } from "@padelaso/domain/invites";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import { getServerAuth } from "@/lib/server-auth";
import { createServerSupabaseClient } from "@/lib/supabase-server";

/** A found group, an unknown code, or a visitor who tried too many wrong codes. */
export type InviteLookup = GroupInvitePreview | "unknown" | "too-many-attempts";

/**
 * The visitor's IP address. On Vercel, x-forwarded-for is set by the edge
 * (a value sent by the client is replaced), so a visitor can't pick it.
 */
export async function visitorAddress(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/**
 * Wrong codes are counted. A signed-in visitor reads with their own session,
 * so the wrong codes count against their account, as when joining; otherwise
 * a guesser could find a code here and then join with it. Signed-out
 * visitors, and WhatsApp fetching the Open Graph image, are counted per IP
 * address: only the service role may name one. Memoized per request.
 */
export const readInvitePreview = cache(async (code: string): Promise<InviteLookup> => {
  try {
    const { user } = await getServerAuth();
    const preview = user
      ? await getGroupInvitePreview(await createServerSupabaseClient(), code)
      : await getGroupInvitePreview(createAdminSupabaseClient(), code, await visitorAddress());
    return preview ?? "unknown";
  } catch (error) {
    if (inviteCodeFailure(error) === "too-many-attempts") return "too-many-attempts";
    throw error;
  }
});

/**
 * The personal invite behind `?p=` (MAR-309), or null when the link is a plain
 * group invite: no token, or one that no longer links anyone. Read like the
 * preview: with the visitor's session, or the service role when signed out.
 * The token is 128 random bits, so this read isn't rate limited.
 */
export async function readPlayerInvite(code: string, token: string | null): Promise<PlayerInvite | null> {
  if (!token) return null;
  const { user } = await getServerAuth();
  const client = user ? await createServerSupabaseClient() : createAdminSupabaseClient();
  return getPlayerInvite(client, code, token);
}
