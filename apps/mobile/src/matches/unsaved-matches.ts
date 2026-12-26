import { useSyncExternalStore } from "react";
import type { CreateMatchRequest, PlayerSummary } from "@padelaso/data/queries";
import type { TypedPlayer } from "@padelaso/domain/players";
import type { Match, ScheduledMatch } from "@padelaso/domain/types";
import { inBackground, reportWriteFailure } from "../writes/background.ts";

/*
 * New matches and deletions shown before the server has them (../writes/background).
 *
 * A new match opens on its screen under its create_match retry key while the save
 * runs. Once saved, the screen moves to the match's own ID; if create_match refuses
 * it or the save fails, the form comes back with the draft (`RecordDraft`) and why.
 * If that screen was closed meanwhile, the notice over every screen offers the form
 * until it's opened or discarded (../writes/write-failure-notice, MAR-809).
 * A deleted match is hidden from the lists until its delete settles.
 */

/** What the form held, so a save that failed can bring it back as it was. */
export interface RecordDraft {
  daysAgo: number;
  court: string;
  /** Players typed into the form, saved just before the match. */
  typed: TypedPlayer[];
  chosen: string[];
  team1: string[];
  team2: string[];
  sets: { team1: string; team2: string }[];
  /** The choices the retry key was made for: sent again unchanged, they replay the same request. */
  signature: string;
  /** The scheduled match this is the result of, and the ID its result is saved with, the same on every retry. */
  scheduled?: ScheduledMatch;
  resultId: string;
}

export type SaveState =
  | { status: "saving" }
  | { status: "saved"; matchId: string }
  /** create_match's refusal code, or null when the save failed without an answer. */
  | { status: "failed"; code: string | null };

export interface UnsavedMatch {
  key: string;
  match: Match;
  players: ReadonlyMap<string, PlayerSummary>;
  request: CreateMatchRequest;
  draft: RecordDraft;
  state: SaveState;
}

const unsaved = new Map<string, UnsavedMatch>();
const hidden = new Set<string>();
let hiddenSnapshot: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const changed = () => {
  hiddenSnapshot = new Set(hidden);
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * Saves a new match in the background. `request.idempotencyKey` names it until
 * it's saved; `onSaved` runs once the server has it, even after its screen closed.
 */
export function saveMatch(
  entry: Omit<UnsavedMatch, "key" | "state">,
  save: (request: CreateMatchRequest) => Promise<{ status: "rejected"; code: string } | { status: "created" | "replayed" | "duplicate"; match: { id: string } }>,
  onSaved: (matchId: string) => void,
): string {
  const key = entry.request.idempotencyKey!;
  unsaved.set(key, { ...entry, key, state: { status: "saving" } });
  changed();
  const settle = (state: SaveState) => {
    const current = unsaved.get(key);
    if (current) unsaved.set(key, { ...current, state });
    changed();
  };
  void inBackground(() => save(entry.request)).then(
    (result) => {
      if (result.status === "rejected") {
        if (result.code === "ALREADY_RECORDED") reportWriteFailure("alreadyRecorded");
        return settle({ status: "failed", code: result.code });
      }
      settle({ status: "saved", matchId: result.match.id });
      onSaved(result.match.id);
    },
    () => settle({ status: "failed", code: null }),
  );
  return key;
}

/** The match saving under `key`, or saved from it: undefined for any other ID. */
export function useUnsavedMatch(key: string): UnsavedMatch | undefined {
  return useSyncExternalStore(subscribe, () => unsaved.get(key));
}

/** The match just saved as `matchId`, to show while its screen reads it. */
export function savedMatch(matchId: string): UnsavedMatch | undefined {
  return [...unsaved.values()].find((entry) => entry.state.status === "saved" && entry.state.matchId === matchId);
}

/** The draft and refusal of a save that failed, for the form; `discardFailedSave` once it has them. */
export function failedSave(key: string): { draft: RecordDraft; request: CreateMatchRequest; code: string | null } | null {
  const entry = unsaved.get(key);
  if (!entry || entry.state.status !== "failed") return null;
  return { draft: entry.draft, request: entry.request, code: entry.state.code };
}

/** Forgets a failed save: the form took it back, or the person doesn't want it. */
export function discardFailedSave(key: string) {
  if (unsaved.get(key)?.state.status !== "failed") return;
  unsaved.delete(key);
  changed();
}

/**
 * The last of this person's saves that failed and can be tried again. A result
 * someone else already recorded can't, and another account's match isn't theirs to see.
 */
export function recoverableSave(userId: string | undefined): UnsavedMatch | undefined {
  return [...unsaved.values()].findLast(
    ({ state, match }) => state.status === "failed" && state.code !== "ALREADY_RECORDED" && match.createdBy === userId,
  );
}

export function useRecoverableSave(userId: string | undefined): UnsavedMatch | undefined {
  return useSyncExternalStore(subscribe, () => recoverableSave(userId));
}

/** Deletes in the background, hiding the match from the lists; it shows again if the delete fails. */
export function deleteInBackground(matchId: string, remove: () => Promise<unknown>) {
  hidden.add(matchId);
  changed();
  // Once deleted it stays hidden: a list read before the delete may still hold it.
  return inBackground(remove).catch((error: unknown) => {
    hidden.delete(matchId);
    changed();
    throw error;
  });
}

/** The matches being deleted: lists leave them out. */
export function useDeletingMatches(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => hiddenSnapshot);
}
