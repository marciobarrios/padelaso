import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { getGroupInvitePreview } from "@padelaso/data/queries";

/**
 * The preview is public, so it's read with the anon key and no cookies: the
 * page, its metadata and its Open Graph image (fetched by WhatsApp with no
 * session) all see the same thing. Memoized per request.
 */
export const readInvitePreview = cache(async (code: string) => {
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  return getGroupInvitePreview(client, code);
});
