"use client";

import { useEffect, useState } from "react";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";

/**
 * The one-time notices of the Temporada tab (MAR-236 §4.5, §4.6):
 * - "retroactive": the group has seasons worked out after they ended.
 * - "reenabled": this viewer saw seasons switched off, and now they are on.
 *
 * Each shows once per viewer and group. What a viewer has seen lives in this
 * browser's storage: it is a convenience, so losing it only shows a notice
 * again. Showing one counts as seeing it; dismissing hides it right away.
 */
export type SeasonNotice = "retroactive" | "reenabled";

const key = (userId: string, groupId: string, name: "retroactive" | "reenabled" | "disabled") =>
  `padelaso:season-notice:${name}:${userId}:${groupId}`;

function read(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function write(name: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    // Storage blocked: the notice may show again later.
  }
}

/** This viewer saw seasons switched off in the group: when they come back on, show "reenabled". */
export function noteSeasonsOff(userId: string, groupId: string) {
  // Once per viewer and group: after the first re-enabled notice, later cycles show nothing.
  if (!read(key(userId, groupId, "reenabled"))) write(key(userId, groupId, "disabled"), "1");
}

/** Records what `seasons` shows this viewer and returns the notice to show now, if any. */
export function takeSeasonNotice(userId: string, seasons: GroupSeasons): SeasonNotice | null {
  const disabled = key(userId, seasons.groupId, "disabled");
  const retroactive = key(userId, seasons.groupId, "retroactive");
  const reenabled = key(userId, seasons.groupId, "reenabled");
  if (!seasons.seasonsEnabled) {
    noteSeasonsOff(userId, seasons.groupId);
    return null;
  }
  if (read(disabled)) {
    write(disabled, null);
    write(reenabled, "1");
    // The re-enabled card already explains the recalculated seasons.
    write(retroactive, "1");
    return "reenabled";
  }
  if (!read(retroactive) && seasons.seasons.some((season) => season.backfilledAt !== null)) {
    write(retroactive, "1");
    return "retroactive";
  }
  return null;
}

/**
 * The notice to show on the active group's Temporada tab, and how to dismiss
 * it. Seasons seen off are recorded whatever the tab.
 */
export function useSeasonNotice(
  userId: string | undefined,
  seasons: GroupSeasons | undefined,
  /** The Temporada tab is open: only then does a notice count as seen. */
  visible: boolean,
): { notice: SeasonNotice | null; dismiss: () => void } {
  const [shown, setShown] = useState<{ groupId: string; notice: SeasonNotice } | null>(null);
  useEffect(() => {
    if (!userId || !seasons || (seasons.seasonsEnabled && !visible)) return;
    const notice = takeSeasonNotice(userId, seasons);
    if (notice) queueMicrotask(() => setShown({ groupId: seasons.groupId, notice }));
  }, [userId, seasons, visible]);
  return {
    notice: shown && seasons?.seasonsEnabled && shown.groupId === seasons.groupId ? shown.notice : null,
    dismiss: () => setShown(null),
  };
}
