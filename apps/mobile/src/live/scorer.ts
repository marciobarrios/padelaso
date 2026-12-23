import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { executeNativeCommand, fetchNativeSnapshot } from "@padelaso/data/native";
import { supabase } from "../auth/client";
import type { AuthState } from "../auth/controller";
import { settings } from "../config/settings";
import { announceGroupChange } from "../groups/group-changes";
import { ScoreQueue, type ScoreQueueState } from "./score-queue";
import { ScoreSync } from "./score-sync";

/*
 * One queue per user and match for the whole app process, so leaving the
 * scorer doesn't drop taps still being sent. The client ID is new each launch,
 * which keeps sequences increasing without storing a counter: a command stored
 * before a restart keeps the client ID and sequence it was first sent with.
 *
 * Each queue is stored in its own file, `score-queue/<user>/<match>.json` in the
 * app's documents, written to a temporary file and moved into place.
 */
const clientId = Crypto.randomUUID();
let sequence = 0;
const queues = new Map<string, ScoreQueue>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const folderFor = (userId: string) => new Directory(Paths.document, "score-queue", userId);

/*
 * Replacing the file deletes it before moving the new one in, so a launch that
 * finds only the temporary file reads that: it was complete before the move.
 */
async function load(userId: string, matchId: string): Promise<string | null> {
  const folder = folderFor(userId);
  const file = new File(folder, `${matchId}.json`);
  if (file.exists) return file.text();
  const temporary = new File(folder, `${matchId}.json.tmp`);
  return temporary.exists ? temporary.text() : null;
}

async function save(userId: string, matchId: string, raw: string | null) {
  const folder = folderFor(userId);
  const file = new File(folder, `${matchId}.json`);
  const temporary = new File(folder, `${matchId}.json.tmp`);
  if (raw === null) {
    if (file.exists) file.delete();
    if (temporary.exists) temporary.delete();
    return;
  }
  folder.create({ idempotent: true, intermediates: true });
  await temporary.write(raw);
  await temporary.move(file, { overwrite: true });
}

/**
 * A client that sends only with this token, so a command goes out as the
 * account that was checked, whatever the app's session becomes meanwhile.
 */
let tokenClient: { token: string; client: SupabaseClient } | null = null;
function clientFor(token: string): SupabaseClient | null {
  if (settings.status !== "configured") return null;
  if (tokenClient?.token !== token)
    tokenClient = { token, client: createClient(settings.url, settings.publishableKey, { accessToken: async () => token }) };
  return tokenClient.client;
}

/** The matches with a stored queue for this user. */
function storedMatches(userId: string): string[] {
  try {
    const folder = folderFor(userId);
    if (!folder.exists) return [];
    // A leftover temporary file is a queue whose move was cut short.
    const ids = folder.list().map((entry) => entry.name.replace(/\.json(\.tmp)?$/, ""));
    return [...new Set(ids)].filter((id) => UUID.test(id));
  } catch {
    return [];
  }
}

/** The users with stored queues on this phone. */
function storedUsers(): string[] {
  try {
    const folder = new Directory(Paths.document, "score-queue");
    return folder.exists ? folder.list().map((entry) => entry.name).filter((id) => UUID.test(id)) : [];
  } catch {
    return [];
  }
}

/** Stops every queue of an account that signed out, and drops its stored taps. */
function signOutQueues(userId: string) {
  // A queue not yet read drops its stored taps as soon as it reads them.
  for (const matchId of storedMatches(userId)) queueFor(userId, matchId);
  for (const [key, queue] of queues) {
    if (!key.startsWith(`${userId}:`)) continue;
    queue.signOut();
    queues.delete(key);
  }
}

function queueFor(userId: string, matchId: string): ScoreQueue {
  const key = `${userId}:${matchId}`;
  let queue = queues.get(key);
  if (!queue) {
    queue = new ScoreQueue(matchId, {
      userId,
      load: () => load(userId, matchId),
      save: (raw) => save(userId, matchId, raw),
      send: async (command, accessToken) => {
        const client = clientFor(accessToken);
        if (!client) throw new Error("Supabase is not configured");
        const result = await executeNativeCommand(client, command);
        // Sent late, after a restart say, the match may already show its old score (MAR-574).
        if (result.ok) announceGroupChange(result.data.snapshot.groupId);
        return result;
      },
      currentUser: async () => {
        if (!supabase) return null;
        const { data, error } = await supabase.auth.getSession();
        // An error (an offline refresh, say) isn't a sign-out.
        if (error) return undefined;
        const session = data.session;
        return session ? { id: session.user.id, accessToken: session.access_token } : null;
      },
      now: Date.now,
      uuid: Crypto.randomUUID,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      clientId,
      nextSequence: () => ++sequence,
    });
    queues.set(key, queue);
  }
  return queue;
}

/** How the last read of the match went: "missing" covers deleted and no longer a member. */
export type ScoreLoad = "loading" | "ready" | "failed" | "missing" | "signedOut";

/**
 * Starts sending the taps the signed-in user left on this phone for any
 * match, not just the live one: a restart or a change of live match never
 * strands them. Signing out, by hand or because the sign-in ended, stops the
 * queues and drops every stored tap on the phone; so does another account
 * signing in. A session that can't be checked right now (`error`, offline)
 * drops nothing: the queues keep retrying.
 */
export function useStoredScoreQueues(userId: string | undefined, status: AuthState["status"]) {
  const owner = useRef<string | null>(null);
  useEffect(() => {
    if (status === "signedOut") {
      owner.current = null;
      for (const user of storedUsers()) signOutQueues(user);
      return;
    }
    if (status !== "ready" || !userId || !UUID.test(userId)) return;
    if (owner.current && owner.current !== userId) signOutQueues(owner.current);
    owner.current = userId;
    for (const matchId of storedMatches(userId)) queueFor(userId, matchId);
  }, [userId, status]);
}

const EMPTY: ScoreQueueState = {
  restored: false,
  snapshot: null,
  pending: [],
  retrying: false,
  problem: null,
  staleReads: 0,
  awaitingSnapshot: false,
};
const noop = () => () => {};

/**
 * The scorer for a match: the queue's state, and `reload` to read the match's
 * canonical score again. Reads on open, on coming back to the foreground, when
 * the queue stops on a change made elsewhere, and when realtime reports a
 * change to the match or its highlights or joins again after a dropped
 * connection (MAR-572).
 */
export function useScorer(userId: string, matchId: string | null) {
  const queue = matchId ? queueFor(userId, matchId) : null;
  const state = useSyncExternalStore(queue?.subscribe ?? noop, queue?.getState ?? (() => EMPTY));
  const [load, setLoad] = useState<ScoreLoad>("loading");
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") reload();
    });
    return () => subscription.remove();
  }, [reload]);

  // Changes made on the web, another phone or the Watch.
  useEffect(() => {
    const client = supabase;
    if (!queue || !client) return;
    const { matchId } = queue;
    const sync = new ScoreSync({ getState: queue.getState, subscribe: queue.subscribe, reload });
    const events = { schema: "public", table: "match_events", filter: `match_id=eq.${matchId}` } as const;
    const channel = client
      .channel(`scorer:${matchId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `id=eq.${matchId}` }, () =>
        sync.changed({ table: "matches" }),
      )
      .on("postgres_changes", { event: "INSERT", ...events }, (payload) => {
        const id = (payload.new as { id?: unknown }).id;
        sync.changed({ table: "match_events", type: "INSERT", eventId: typeof id === "string" ? id : null });
      })
      .on("postgres_changes", { event: "UPDATE", ...events }, () =>
        sync.changed({ table: "match_events", type: "UPDATE", eventId: null }),
      )
      // Realtime can't filter deletes by match: ScoreSync keeps those of the events shown.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "match_events" }, (payload) => {
        const id = (payload.old as { id?: unknown }).id;
        sync.changed({ table: "match_events", type: "DELETE", eventId: typeof id === "string" ? id : null });
      })
      // Joining again after a dropped connection reports SUBSCRIBED again.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") sync.connected();
      });
    return () => {
      sync.dispose();
      void client.removeChannel(channel);
    };
  }, [queue, reload]);

  // Stopping on a change made elsewhere reads the score again.
  const { staleReads } = state;
  useEffect(() => {
    if (!queue || !supabase) return;
    let cancelled = false;
    void fetchNativeSnapshot(supabase, queue.matchId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        queue.applySnapshot(result.data);
        setLoad("ready");
        return;
      }
      const { code } = result.error;
      const next: ScoreLoad =
        code === "NOT_FOUND" || code === "FORBIDDEN" ? "missing" : code === "AUTH_EXPIRED" || code === "AUTH_STALE" ? "signedOut" : "failed";
      setLoad(next);
    });
    return () => {
      cancelled = true;
    };
  }, [queue, attempt, staleReads]);

  return { queue, state, load, reload };
}
