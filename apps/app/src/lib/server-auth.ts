import { cache } from "react";
import { cookies } from "next/headers";
import { createServerSupabaseClient } from "./supabase-server";
import { mapGroup } from "./mappers";
import { ACTIVE_GROUP_COOKIE } from "./active-group-cookie";
import type { Group } from "@padelaso/domain/types";
import type { User } from "@supabase/supabase-js";

interface ServerAuthResult {
  user: User | null;
  groups: Group[];
  activeGroupId: string | null;
}

export const getServerAuth = cache(async (): Promise<ServerAuthResult> => {
  const cookieStore = await cookies();
  const activeGroupId =
    cookieStore.get(ACTIVE_GROUP_COOKIE)?.value ?? null;

  // Skip the network call entirely when no Supabase auth cookies exist.
  // This keeps the login page and public routes fast.
  const hasAuthCookies = cookieStore
    .getAll()
    .some((c) => c.name.startsWith("sb-"));
  if (!hasAuthCookies) {
    return { user: null, groups: [], activeGroupId };
  }

  const supabase = await createServerSupabaseClient();
  // Refreshes an expired session. Its user comes from the cookie, so only
  // `getUser` below says who this is.
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { user: null, groups: [], activeGroupId };

  // Without a token, `getUser` holds the client's session lock until Auth
  // answers, and the groups request would wait for it.
  const [{ data: { user } }, { data }] = await Promise.all([
    supabase.auth.getUser(session.access_token),
    supabase.from("groups").select("*").order("created_at"),
  ]);
  // Supabase can still return groups for an account that Auth refuses.
  const groups = user && data ? data.map(mapGroup) : [];

  return { user, groups, activeGroupId };
});
