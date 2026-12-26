import { cache } from "react";
import { getScheduledMatchAsMember, getScheduledMatchInvite } from "@padelaso/data/queries";
import { inviteCodeFailure } from "@padelaso/domain/invites";
import { visitorAddress } from "@/app/join/[code]/_lib/invite-preview";
import { getServerAuth } from "@/lib/server-auth";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import { createServerSupabaseClient } from "@/lib/supabase-server";

/**
 * The match behind a link (MAR-798). `member`: the visitor is in its group, so
 * the code doesn't matter, even one the group has changed since. Everyone else
 * needs both, and wrong links are counted as in readInvitePreview. Memoized
 * per request.
 */
export const readMatchInvite = cache(async (code: string, matchId: string) => {
  const { user } = await getServerAuth();
  const client = user ? await createServerSupabaseClient() : createAdminSupabaseClient();
  const member = user && (await getScheduledMatchAsMember(client, matchId));
  if (member) return { kind: "member" as const, ...member };
  try {
    const match = await getScheduledMatchInvite(client, code, matchId, user ? null : await visitorAddress());
    return match ? { kind: "invite" as const, match } : { kind: "unknown" as const };
  } catch (error) {
    if (inviteCodeFailure(error) === "too-many-attempts") return { kind: "too-many-attempts" as const };
    throw error;
  }
});
