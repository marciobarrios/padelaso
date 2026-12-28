import { cache } from "react";
import { redirect } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { hasAdminHandoverNotice, listGroupMatchEvents, listGroupMatchVotes, listMatches, listUpcomingMatches } from "@padelaso/data/queries";
import { loadCompetition } from "./competition";
import { createServerSupabaseClient } from "./supabase-server";
import { mapGroupMember, mapPlayer } from "./mappers";
import { getSampleGroup, getServerAuth } from "./server-auth";
import type { GroupId } from "@padelaso/domain/types";

/** The group on screen: the sample while someone explores it, otherwise one of theirs. Resolve it before loading any group data. */
export async function requireActiveGroup(returnTo?: string) {
  const { user, groups, activeGroupId } = await getServerAuth();
  if (!user) redirect(returnTo ? `/login?redirectTo=${encodeURIComponent(returnTo)}` : "/login");
  const sample = await getSampleGroup();
  if (sample) return { user, activeGroup: sample };
  if (groups.length === 0) redirect("/groups/onboarding");

  const activeGroup =
    groups.find((g) => g.id === activeGroupId) ?? groups[0];
  return { user, activeGroup };
}

// Only Stats needs the event and vote histories. In particular, prefetching
// Players should cost one roster read regardless of the number of matches.
const fetchPlayers = cache(async (groupId: GroupId) => {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.from("players").select("*").eq("group_id", groupId).order("name");
  return data?.map(mapPlayer) ?? [];
});

const fetchMatches = cache(async (groupId: GroupId) => {
  const supabase = await createServerSupabaseClient();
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

/** The active group's scheduled matches; undefined when they couldn't be read, so the browser reads them. */
export async function requireUpcomingMatches() {
  const { activeGroup } = await requireActiveGroup();
  const supabase = await createServerSupabaseClient();
  return listUpcomingMatches(supabase, activeGroup.id).catch((error: unknown) => {
    Sentry.captureException(error, { tags: { operation: "upcoming-matches" } });
    return undefined;
  });
}

/** The active group's members; undefined when they couldn't be read, so the browser reads them. */
export async function requireGroupMembers() {
  const { activeGroup } = await requireActiveGroup();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("group_members").select("*").eq("group_id", activeGroup.id).order("joined_at");
  if (error) Sentry.captureException(error, { tags: { operation: "group-members" } });
  return data?.map(mapGroupMember);
}

/** Whether to tell them the active group is now theirs to run (MAR-423). False when it couldn't be read: Home shows the rest. */
export async function requireAdminHandoverNotice() {
  const { activeGroup } = await requireActiveGroup();
  return hasAdminHandoverNotice(await createServerSupabaseClient(), activeGroup.id).catch((error: unknown) => {
    Sentry.captureException(error, { tags: { operation: "admin-handover-notice" } });
    return false;
  });
}

/** The active group's seasons and standings; undefined when they couldn't be read, so the browser reads them. */
export async function requireCompetition() {
  const { activeGroup } = await requireActiveGroup();
  return loadCompetition(await createServerSupabaseClient(), activeGroup.id).catch((error: unknown) => {
    Sentry.captureException(error, { tags: { operation: "competition" } });
    return undefined;
  });
}

/** The active group's match events; undefined when they couldn't be read, so the browser reads them. */
export async function requireMatchEvents() {
  const { activeGroup } = await requireActiveGroup();
  return listGroupMatchEvents(await createServerSupabaseClient(), activeGroup.id).catch((error: unknown) => {
    Sentry.captureException(error, { tags: { operation: "match-events" } });
    return undefined;
  });
}

export async function requireGroupContext(returnTo?: string) {
  const context = await requireActiveGroup(returnTo);
  const id = context.activeGroup.id;
  const supabase = await createServerSupabaseClient();
  const [players, matches, events, votes] = await Promise.all([
    fetchPlayers(id),
    fetchMatches(id),
    listGroupMatchEvents(supabase, id).catch(() => []),
    listGroupMatchVotes(supabase, id).catch(() => []),
  ]);
  return { ...context, data: { players, matches, events, votes } };
}
