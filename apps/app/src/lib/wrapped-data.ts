import * as Sentry from "@sentry/nextjs";
import { getGroupSeasonStandings, isWrappedBannerDismissed, listWrappedOptOuts } from "@padelaso/data/queries";
import { computeGroupWrapped, computePlayerWrapped, type GroupWrapped, type PlayerWrapped } from "@padelaso/domain/wrapped";
import { latestWrappedYear, wrappedBannerYear } from "@padelaso/domain/wrapped-display";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import type { Group, Player } from "@padelaso/domain/types";
import type { User } from "@supabase/supabase-js";
import { deletedPlayersOf } from "@/cards/wrapped";
import type { GroupListData } from "./server-data";
import { createServerSupabaseClient } from "./supabase-server";

/** The group's timezone, as seasons use it. */
export const groupTimeZone = (group: Group) => group.timezone ?? DEFAULT_GROUP_TIMEZONE;

export interface WrappedStories {
  year: number;
  /** The signed-in user's player in this group, if they have one. */
  me: Player | null;
  /** Null when the user has no player in the group. */
  player: PlayerWrapped | null;
  group: GroupWrapped;
}

/**
 * The active group's newest Wrapped (MAR-496), for the user's player and for
 * the group, from the data the page already read. Null before the first one
 * opens. Membership is checked by the caller's group context and by RLS.
 */
export async function loadWrappedStories(user: User, group: Group, data: GroupListData, now = new Date()): Promise<WrappedStories | null> {
  const timeZone = groupTimeZone(group);
  const year = latestWrappedYear(now, timeZone);
  if (year === null) return null;
  const supabase = await createServerSupabaseClient();
  // Without the opt-outs nobody could be sure to stay unnamed: fail the page instead.
  const [optedOut, standings] = await Promise.all([
    listWrappedOptOuts(supabase, group.id),
    getGroupSeasonStandings(supabase, group.id),
  ]);
  const me = data.players.find((player) => player.userId === user.id) ?? null;
  const input = {
    year,
    timeZone,
    matches: data.matches,
    events: data.events,
    votes: data.votes,
    players: data.players.map(({ id, name }) => ({ id, name })),
    excludedPlayers: new Set(optedOut),
    // The same quarters' champions as the share images (cards/wrapped.tsx).
    deletedPlayers: deletedPlayersOf(data.matches, new Set(data.players.map(({ id }) => id)), standings, timeZone),
    now,
  };
  return {
    year,
    me,
    player: me ? computePlayerWrapped({ ...input, playerId: me.id }) : null,
    group: computeGroupWrapped(input),
  };
}

export interface WrappedBannerInfo {
  year: number;
  /** The group it was worked out for. */
  groupId: string;
  /** The story it opens. */
  scope: "player" | "group";
}

/**
 * The Wrapped banner Home shows, or null: from 1 December to 31
 * January, while the user hasn't closed it, and only when the player's or the
 * group's Wrapped meets its minimum.
 */
export async function wrappedBannerFor(user: User, group: Group, data: GroupListData, now = new Date()): Promise<WrappedBannerInfo | null> {
  const year = wrappedBannerYear(now, groupTimeZone(group));
  if (year === null) return null;
  try {
    const supabase = await createServerSupabaseClient();
    if (await isWrappedBannerDismissed(supabase, year)) return null;
    const stories = await loadWrappedStories(user, group, data, now);
    if (!stories || stories.year !== year) return null;
    // Straight to the story that's ready: the player's, else the group's.
    if (stories.player?.available) return { year, groupId: group.id, scope: "player" };
    return stories.group.available ? { year, groupId: group.id, scope: "group" } : null;
  } catch (error) {
    // A banner is never worth failing Home for.
    Sentry.captureException(error, { tags: { operation: "wrapped-banner" } });
    return null;
  }
}
