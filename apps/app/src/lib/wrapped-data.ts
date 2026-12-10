import * as Sentry from "@sentry/nextjs";
import { isWrappedBannerDismissed } from "@padelaso/data/queries";
import { computeGroupWrapped, computePlayerWrapped, type GroupWrapped, type PlayerWrapped } from "@padelaso/domain/wrapped";
import { latestWrappedYear, wrappedBannerYear } from "@padelaso/domain/wrapped-display";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import type { Group, Player } from "@padelaso/domain/types";
import type { User } from "@supabase/supabase-js";
import { loadWrappedInput } from "@/cards/wrapped";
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
 * the group. Null before the first one opens. It reads the same input as the
 * share images (`loadWrappedInput`), so a slide and its image always agree,
 * also in the final edition stored on its first read (MAR-498). That read
 * fails rather than freeze a partial year: the page's own lists turn a failed
 * read into an empty one. Membership is checked by the caller's group context
 * and by RLS.
 */
export async function loadWrappedStories(user: User, group: Group, data: GroupListData, now = new Date()): Promise<WrappedStories | null> {
  const year = latestWrappedYear(now, groupTimeZone(group));
  if (year === null) return null;
  const input = await loadWrappedInput(await createServerSupabaseClient(), group.id, year, now);
  if (!input) return null;
  const me = data.players.find((player) => player.userId === user.id) ?? null;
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
