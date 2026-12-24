import { cache } from "react";
import { redirect } from "next/navigation";
import { listGroupMatchEvents, listGroupMatchVotes, listMatches } from "@padelaso/data/queries";
import { createServerSupabaseClient } from "./supabase-server";
import { mapPlayer } from "./mappers";
import { getServerAuth } from "./server-auth";
import type { GroupId } from "@padelaso/domain/types";

const getClient = cache(createServerSupabaseClient);

/** Resolve membership before loading any group data. */
export async function requireActiveGroup(returnTo?: string) {
  const { user, groups, activeGroupId } = await getServerAuth();
  if (!user) redirect(returnTo ? `/login?redirectTo=${encodeURIComponent(returnTo)}` : "/login");
  if (groups.length === 0) redirect("/groups/onboarding");

  const activeGroup =
    groups.find((g) => g.id === activeGroupId) ?? groups[0];
  return { user, activeGroup };
}

// Only Stats needs the event and vote histories. In particular, prefetching
// Players should cost one roster read regardless of the number of matches.
const fetchPlayers = cache(async (groupId: GroupId) => {
  const supabase = await getClient();
  const { data } = await supabase.from("players").select("*").eq("group_id", groupId).order("name");
  return data?.map(mapPlayer) ?? [];
});

const fetchMatches = cache(async (groupId: GroupId) => {
  const supabase = await getClient();
  return listMatches(supabase, groupId).catch(() => []);
});

export async function requireRoster(returnTo?: string) {
  const context = await requireActiveGroup(returnTo);
  return { ...context, data: { players: await fetchPlayers(context.activeGroup.id) } };
}

export async function requireMatchList() {
  const context = await requireActiveGroup();
  const id = context.activeGroup.id;
  const [players, matches] = await Promise.all([fetchPlayers(id), fetchMatches(id)]);
  return { ...context, data: { players, matches } };
}

export async function requireGroupContext(returnTo?: string) {
  const context = await requireActiveGroup(returnTo);
  const id = context.activeGroup.id;
  const supabase = await getClient();
  const [players, matches, events, votes] = await Promise.all([
    fetchPlayers(id),
    fetchMatches(id),
    listGroupMatchEvents(supabase, id).catch(() => []),
    listGroupMatchVotes(supabase, id).catch(() => []),
  ]);
  return { ...context, data: { players, matches, events, votes } };
}
