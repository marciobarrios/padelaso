import { cache } from "react";
import { redirect } from "next/navigation";
import { listGroupMatchEvents, listGroupMatchVotes, listMatches } from "@padelaso/data/queries";
import { createServerSupabaseClient } from "./supabase-server";
import { mapPlayer } from "./mappers";
import { getServerAuth } from "./server-auth";
import type {
  GroupId,
  Match,
  Player,
  MatchEvent,
  MatchVote,
  Group,
} from "@padelaso/domain/types";
import type { User } from "@supabase/supabase-js";

export interface GroupListData {
  groupId: GroupId;
  matches: Match[];
  players: Player[];
  events: MatchEvent[];
  votes: MatchVote[];
}

export const fetchGroupListData = cache(
  async (groupId: GroupId): Promise<GroupListData> => {
    const supabase = await createServerSupabaseClient();

    const [
      matches,
      { data: playersData },
      events,
      votes,
    ] = await Promise.all([
      // Same paged reads as the client hooks; a failed read still renders an empty list.
      listMatches(supabase, groupId).catch(() => []),
      supabase
        .from("players")
        .select("*")
        .eq("group_id", groupId)
        .order("name"),
      listGroupMatchEvents(supabase, groupId).catch(() => []),
      listGroupMatchVotes(supabase, groupId).catch(() => []),
    ]);

    return {
      groupId,
      matches,
      players: playersData?.map(mapPlayer) ?? [],
      events,
      votes,
    };
  }
);

export interface GroupContext {
  user: User;
  activeGroup: Group;
  data: GroupListData;
}

/**
 * Resolves the auth/active-group context for an authenticated page.
 * Redirects to /login (back to `returnTo` after signing in) or
 * /groups/onboarding when the user can't see this page.
 */
export async function requireGroupContext(returnTo?: string): Promise<GroupContext> {
  const { user, groups, activeGroupId } = await getServerAuth();
  if (!user) redirect(returnTo ? `/login?redirectTo=${encodeURIComponent(returnTo)}` : "/login");
  if (groups.length === 0) redirect("/groups/onboarding");

  const activeGroup =
    groups.find((g) => g.id === activeGroupId) ?? groups[0];
  const data = await fetchGroupListData(activeGroup.id);
  return { user, activeGroup, data };
}
