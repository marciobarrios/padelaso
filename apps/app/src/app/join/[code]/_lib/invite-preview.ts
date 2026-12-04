import { cache } from "react";
import { headers } from "next/headers";
import { getGroupInvitePreview, type GroupInvitePreview } from "@padelaso/data/queries";
import { inviteCodeFailure } from "@padelaso/domain/invites";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";

/** A found group, an unknown code, or a visitor who tried too many wrong codes. */
export type InviteLookup = GroupInvitePreview | "unknown" | "too-many-attempts";

/**
 * The visitor's IP address. On Vercel, x-forwarded-for is set by the edge
 * (a value sent by the client is replaced), so a visitor can't pick it.
 */
async function visitorAddress(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/**
 * The page, its metadata and its Open Graph image (fetched by WhatsApp with no
 * session) all read the same preview, with no user session. Wrong codes are
 * counted per visitor, so it's read on the server with the service role,
 * which is the only role that may pass the visitor's address. Memoized per
 * request.
 */
export const readInvitePreview = cache(async (code: string): Promise<InviteLookup> => {
  try {
    return (await getGroupInvitePreview(createAdminSupabaseClient(), code, await visitorAddress())) ?? "unknown";
  } catch (error) {
    if (inviteCodeFailure(error) === "too-many-attempts") return "too-many-attempts";
    throw error;
  }
});
