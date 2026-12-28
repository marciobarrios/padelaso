import { cache } from "react";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { SAMPLE_GROUP_ID } from "@padelaso/domain/groups";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { createServerSupabaseClient } from "./supabase-server";
import { mapGroup } from "./mappers";
import { ACTIVE_GROUP_COOKIE, SAMPLE_GROUP_COOKIE } from "./active-group-cookie";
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

/**
 * The sample group while the signed-in person looks around it (MAR-833), or
 * null. Only members can read `groups`, so its row is written here. Apart from
 * `getServerAuth`, which the page's language waits for.
 */
export const getSampleGroup = cache(async (): Promise<Group | null> => {
  const [{ user }, cookieStore] = await Promise.all([getServerAuth(), cookies()]);
  if (!user || !cookieStore.has(SAMPLE_GROUP_COOKIE)) return null;
  const t = await getTranslations("groups.sample");
  return {
    id: SAMPLE_GROUP_ID,
    name: t("name"),
    emoji: "🎾",
    inviteCode: "",
    createdBy: "",
    createdAt: "",
    timezone: DEFAULT_GROUP_TIMEZONE,
    seasonsEnabled: true,
  };
});
