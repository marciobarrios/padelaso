import { after } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { getWrappedSnapshot, isWrappedBannerDismissed } from "@padelaso/data/queries";
import { computeGroupWrapped, computePlayerWrapped, getWrappedEdition, wrappedAvailability, type GroupWrapped, type PlayerWrapped } from "@padelaso/domain/wrapped";
import { latestWrappedYear, wrappedBannerYear } from "@padelaso/domain/wrapped-display";
import { isSampleGroup } from "@padelaso/domain/groups";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import type { Group, Match, Player } from "@padelaso/domain/types";
import type { User } from "@supabase/supabase-js";
import { loadWrappedInput } from "@/cards/wrapped";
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
export async function loadWrappedStories(user: User, group: Group, data: { players: Player[] }, now = new Date()): Promise<WrappedStories | null> {
  if (isSampleGroup(group.id)) return null;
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
 * group's Wrapped meets its minimum. Worked out from the page's own lists
 * (`data`, still loading), so it adds no wait after them; a match list that
 * failed is empty and shows no banner. In January the group's stored final
 * edition decides, as in the story.
 */
export async function wrappedBannerFor(
  user: User,
  group: Group,
  data: Promise<{ players: Player[]; matches: Match[] }>,
  now = new Date(),
): Promise<WrappedBannerInfo | null> {
  if (isSampleGroup(group.id)) return null;
  const timeZone = groupTimeZone(group);
  const year = wrappedBannerYear(now, timeZone);
  if (year === null) return null;
  try {
    const supabase = await createServerSupabaseClient();
    const final = getWrappedEdition(year, timeZone, now) === "final";
    const [{ players, matches }, dismissed, snapshot] = await Promise.all([
      data,
      isWrappedBannerDismissed(supabase, year),
      final ? getWrappedSnapshot(supabase, group.id, year) : null,
    ]);
    if (dismissed) return null;
    if (final && !snapshot) {
      // Home is usually the final edition's first read, the one that stores it
      // (MAR-498). It reads everything again, and fails rather than freeze a
      // partial year: `data` may be a failed read turned into an empty list.
      after(() =>
        loadWrappedInput(supabase, group.id, year, now).catch((error) => {
          Sentry.captureException(error, { tags: { operation: "wrapped-freeze" } });
        }),
      );
    }
    const me = players.find((player) => player.userId === user.id);
    const available = wrappedAvailability(
      { year, timeZone: snapshot?.timeZone ?? timeZone, matches: snapshot?.matches ?? matches, now },
      me?.id ?? null,
    );
    // Straight to the story that's ready: the player's, else the group's.
    if (available.player) return { year, groupId: group.id, scope: "player" };
    return available.group ? { year, groupId: group.id, scope: "group" } : null;
  } catch (error) {
    // A banner is never worth failing Home for.
    Sentry.captureException(error, { tags: { operation: "wrapped-banner" } });
    return null;
  }
}
