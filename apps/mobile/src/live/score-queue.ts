// Pure, so node tests can run it (tests/score-queue.test.mjs). No React, no Supabase.
import type { NativeAcknowledgement, NativeCommand, NativeError, NativeSnapshot } from "@padelaso/data/contracts";
import type { ScoringTarget } from "./live-match-target";

/** The event types a new highlight may have. */
export type EventType = Extract<NativeCommand, { kind: "event.create" }>["type"];

/*
 * The phone scorer's outbox (MAR-569). Each tap becomes one command with its
 * own ID, made at the tap and never changed after it's first sent: a retry
 * after an unknown outcome (timeout, network error, INTERNAL_ERROR, IN_FLIGHT)
 * sends the identical command, and the server replays its receipt if the first
 * one committed. Commands go one at a time, in tap order.
 *
 * The queue never rebases a tap onto a score it didn't see: a queued tap is sent
 * against the revision of this phone's previous acknowledged command, so a
 * change made meanwhile on another device makes it STALE_*, and the queue drops
 * it and every tap after it and asks for a reload (`problem: "stale"`).
 * Corrections and new sets are only accepted with nothing pending.
 *
 * Highlights (MAR-571) go through the same queue: `event.create` carries an
 * event ID made at the tap, so a retry never adds the event twice, and
 * `event.undo` names the one saved event the user picked.
 *
 * Kept on the device (MAR-570), one file per user and match, through `load`
 * and `save`. A command is stored before its first send, so a restart retries
 * the identical command (same ID, client, sequence and revision) and the
 * server replays it if it had already committed. Taps that were never sent are
 * sent after it against the revision it leaves, as they would have been. When
 * the queue drops taps it stores why, so the next open still says what
 * happened to them. The file is only ever read for the user and match it
 * names: another account, or another live match, never sends these taps.
 */

export type ScoreIntent =
  | { kind: "score.delta"; setId: string; team: 1 | 2; delta: 1 | -1 }
  | { kind: "score.correct"; setId: string; score: { team1Score: number; team2Score: number } }
  | { kind: "set.create"; afterSetId: string | null; setId: string }
  | { kind: "event.create"; eventId: string; playerId: string; type: EventType }
  | { kind: "event.undo"; eventId: string };

export type PendingTap = Readonly<{
  commandId: string;
  target: ScoringTarget;
  sessionId: string;
  intent: ScoreIntent;
  createdAt: string;
  expiresAt: string;
}>;

/** Why the queue stopped. All but "auth" dropped the pending taps. */
export type ScoreProblem = "stale" | "auth" | "signedOut" | "forbidden" | "missing" | "expired" | "rejected";

export type ScoreQueueState = Readonly<{
  /** The taps stored on the device have been read; taps wait until then. */
  restored: boolean;
  snapshot: NativeSnapshot | null;
  pending: readonly PendingTap[];
  /** The last attempt had an unknown outcome; the same command is being retried. */
  retrying: boolean;
  problem: ScoreProblem | null;
  /**
   * Bumped each time the queue stops on a change made elsewhere: the screen
   * reads the score again. Taps wait for that read (`awaitingSnapshot`).
   */
  staleReads: number;
  awaitingSnapshot: boolean;
}>;

export type SendResult = { ok: true; data: NativeAcknowledgement } | { ok: false; error: NativeError };

export type ScoreQueueDeps = {
  /** The account this queue's taps belong to. */
  userId: string;
  /** The stored queue for this user and match, null for none. */
  load(): Promise<string | null>;
  /** Stores the queue, null to remove it. Resolves once it's on the device. */
  save(raw: string | null): Promise<void>;
  /** Sends with exactly this access token, the one whose user was checked. */
  send(command: NativeCommand, accessToken: string): Promise<SendResult>;
  /** The signed-in user now, null when signed out, undefined when it can't tell (offline refresh). */
  currentUser(): Promise<{ id: string; accessToken: string } | null | undefined>;
  now(): number;
  uuid(): string;
  wait(ms: number): Promise<void>;
  clientId: string;
  /** Strictly increasing for this client. */
  nextSequence(): number;
};

/** A request that hasn't answered by then is an unknown outcome. */
export const SEND_TIMEOUT_MS = 10_000;
/** The longest the server accepts; after that a stored tap is dropped. */
export const TAP_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Taps kept at once for a match; more wait until these are saved. */
export const MAX_PENDING = 100;
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

const UNKNOWN: unique symbol = Symbol("unknown");

function problemFor(code: NativeError["code"]): ScoreProblem | null {
  switch (code) {
    case "INTERNAL_ERROR":
    case "IN_FLIGHT":
      return null;
    case "STALE_REVISION":
    case "STALE_SESSION":
    case "STALE_SET":
    case "OUT_OF_ORDER":
      return "stale";
    case "AUTH_EXPIRED":
    case "AUTH_STALE":
      return "auth";
    case "FORBIDDEN":
      return "forbidden";
    case "NOT_FOUND":
      return "missing";
    case "COMMAND_EXPIRED":
      return "expired";
    default:
      return "rejected";
  }
}

const PROBLEMS: readonly ScoreProblem[] = ["stale", "auth", "signedOut", "forbidden", "missing", "expired", "rejected"];
const INTENTS: readonly ScoreIntent["kind"][] = ["score.delta", "score.correct", "set.create", "event.create", "event.undo"];

type StoredQueue = {
  version: 1;
  userId: string;
  matchId: string;
  base: number | null;
  pending: PendingTap[];
  /** The commands already sent at least once, frozen. */
  sent: NativeCommand[];
  /** Why the last taps were dropped, until the user has seen it. */
  problem: ScoreProblem | null;
};

const isString = (value: unknown): value is string => typeof value === "string";

/**
 * The stored queue for this user and match, or null for none, anything
 * unreadable, or one that names another account or match.
 */
export function parseStoredQueue(raw: string | null, userId: string, matchId: string) {
  if (!raw) return null;
  let value: StoredQueue;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || value.version !== 1) return null;
  if (value.userId !== userId || value.matchId !== matchId) return null;
  if (!Array.isArray(value.pending) || !Array.isArray(value.sent) || value.pending.length > MAX_PENDING) return null;
  if (value.base !== null && !Number.isInteger(value.base)) return null;
  if (value.problem !== null && !PROBLEMS.includes(value.problem)) return null;
  const ids = new Set<string>();
  for (const tap of value.pending) {
    if (typeof tap !== "object" || tap === null || !isString(tap.commandId) || !isString(tap.sessionId)) return null;
    if (tap.target?.userId !== userId || tap.target.matchId !== matchId || !isString(tap.target.groupId)) return null;
    if (!INTENTS.includes(tap.intent?.kind) || !isString(tap.createdAt) || Number.isNaN(Date.parse(tap.expiresAt)))
      return null;
    ids.add(tap.commandId);
  }
  for (const command of value.sent) {
    if (typeof command !== "object" || command === null || !ids.has(command.commandId)) return null;
    if (command.matchId !== matchId) return null;
  }
  return value;
}

export class ScoreQueue {
  private state: ScoreQueueState = {
    restored: false,
    snapshot: null,
    pending: [],
    retrying: false,
    problem: null,
    staleReads: 0,
    awaitingSnapshot: false,
  };
  /** The revision the next queued tap is sent against. */
  private base: number | null = null;
  /** Commands frozen at their first send, by command ID. */
  private sent = new Map<string, NativeCommand>();
  /** The frozen commands known to be stored: only these may be sent. */
  private stored = new Set<string>();
  private running = false;
  private wake: (() => void) | null = null;
  private listeners = new Set<() => void>();
  /** Saves run in order, so the last state is the one stored. */
  private writes: Promise<void> = Promise.resolve();
  /** Signed out: nothing is sent or stored any more. */
  private closed = false;

  readonly matchId: string;
  private readonly deps: ScoreQueueDeps;
  /** Resolves once the stored taps are read and sending has started. */
  readonly ready: Promise<void>;

  constructor(matchId: string, deps: ScoreQueueDeps) {
    this.matchId = matchId;
    this.deps = deps;
    this.ready = this.restore();
  }

  private async restore() {
    const raw = await this.deps.load().catch(() => null);
    const stored = parseStoredQueue(raw, this.deps.userId, this.matchId);
    if (this.closed) {
      // Signed out while reading: drop what was stored, and say so next time.
      if (stored && stored.pending.length > 0) {
        const dropped: StoredQueue = { ...stored, base: null, pending: [], sent: [], problem: "signedOut" };
        this.writes = this.writes.then(() => this.deps.save(JSON.stringify(dropped))).catch(() => {});
      }
      return;
    }
    if (stored) {
      for (const command of stored.sent) {
        this.sent.set(command.commandId, command);
        this.stored.add(command.commandId);
      }
      // The queued taps go against the revision they were queued after, not a newer read.
      if (stored.pending.length > 0) this.base = stored.base;
      this.set({ pending: stored.pending, problem: stored.problem });
    }
    this.set({ restored: true });
    void this.pump();
  }

  /**
   * Stores the queue as it is now. Only drops are stored with their reason:
   * kept taps are simply sent again on the next launch.
   */
  private save(): Promise<boolean> {
    if (this.closed) return Promise.resolve(false);
    const { pending, problem } = this.state;
    const stored: StoredQueue = {
      version: 1,
      userId: this.deps.userId,
      matchId: this.matchId,
      base: this.base,
      pending: [...pending],
      sent: pending.flatMap((tap) => this.sent.get(tap.commandId) ?? []),
      problem: pending.length === 0 ? problem : null,
    };
    const raw = pending.length === 0 && !stored.problem ? null : JSON.stringify(stored);
    const write = this.writes.then(() => this.deps.save(raw)).then(
      () => true,
      () => false,
    );
    this.writes = write.then(() => {});
    return write;
  }

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(next: Partial<ScoreQueueState>) {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  /**
   * Shows a canonical snapshot unless it's older than the one shown. With
   * nothing pending it also becomes what the next tap is sent against.
   */
  applySnapshot(snapshot: NativeSnapshot) {
    if (snapshot.matchId !== this.matchId) return;
    // Replacing the session also moves the revision on, so one comparison covers both.
    if (this.state.snapshot && snapshot.revision < this.state.snapshot.revision) return;
    if (this.state.pending.length === 0) this.base = snapshot.revision;
    this.set({ snapshot, awaitingSnapshot: false });
  }

  /**
   * Queues the tap and starts sending. False, and nothing queued, when there's
   * no score yet, the queue stopped on a problem, a correction or new set
   * comes while taps are pending, or an undo names an event that isn't saved
   * or is already being undone.
   */
  tap(target: ScoringTarget, intent: ScoreIntent): boolean {
    const { restored, snapshot, pending, problem, awaitingSnapshot } = this.state;
    if (!restored || this.closed || !snapshot || problem || awaitingSnapshot) return false;
    if (target.matchId !== this.matchId || target.userId !== this.deps.userId) return false;
    if (pending.length >= MAX_PENDING) return false;
    if ((intent.kind === "score.correct" || intent.kind === "set.create") && pending.length > 0) return false;
    if (intent.kind === "event.undo") {
      if (!snapshot.events.some((event) => event.id === intent.eventId)) return false;
      if (pending.some((item) => item.intent.kind === "event.undo" && item.intent.eventId === intent.eventId)) return false;
    }
    const now = this.deps.now();
    const tap: PendingTap = Object.freeze({
      commandId: this.deps.uuid(),
      target,
      sessionId: snapshot.sessionId,
      intent,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + TAP_LIFETIME_MS).toISOString(),
    });
    this.set({ pending: [...pending, tap] });
    void this.save();
    void this.pump();
    return true;
  }

  /** Clears the problem; after "auth", sends the kept taps again, unchanged. */
  resume() {
    if (!this.state.problem) {
      this.wake?.();
      return;
    }
    this.set({ problem: null });
    void this.save();
    void this.pump();
  }

  /**
   * The account signed out: drops the taps not yet saved, stores why for the
   * next time this account opens the scorer, and never sends or stores again.
   */
  signOut() {
    if (this.closed) return;
    // Before the stored taps are read, `restore` drops them instead.
    if (this.state.restored && this.state.pending.length > 0) this.stop("signedOut");
    this.closed = true;
    this.wake?.();
  }

  private stop(problem: ScoreProblem, keep = false) {
    if (!keep) {
      for (const tap of this.state.pending) {
        this.sent.delete(tap.commandId);
        this.stored.delete(tap.commandId);
      }
      this.base = this.state.snapshot?.revision ?? null;
    }
    const stale = problem === "stale";
    this.set({
      problem,
      retrying: false,
      pending: keep ? this.state.pending : [],
      staleReads: this.state.staleReads + (stale ? 1 : 0),
      awaitingSnapshot: this.state.awaitingSnapshot || stale,
    });
    void this.save();
  }

  /**
   * The command for the tap, frozen at its first attempt. Null while it isn't
   * stored: a command that could be resent after a restart must be on the
   * device before the server can see it.
   */
  private async command(tap: PendingTap): Promise<NativeCommand | null> {
    const frozen = this.sent.get(tap.commandId) ?? this.freeze(tap);
    if (this.stored.has(tap.commandId)) return frozen;
    if (!(await this.save())) return null;
    this.stored.add(tap.commandId);
    return frozen;
  }

  private freeze(tap: PendingTap): NativeCommand {
    const common = {
      version: 1 as const,
      matchId: tap.target.matchId,
      sessionId: tap.sessionId,
      commandId: tap.commandId,
      clientId: this.deps.clientId,
      sequence: this.deps.nextSequence(),
      expectedRevision: this.base ?? 0,
      createdAt: tap.createdAt,
      expiresAt: tap.expiresAt,
    };
    const command: NativeCommand = { ...common, ...tap.intent };
    this.sent.set(tap.commandId, command);
    return command;
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      this.wake = resolve;
      void this.deps.wait(ms).then(resolve);
    }).finally(() => {
      this.wake = null;
    });
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    let attempt = 0;
    try {
      while (this.state.restored && this.state.pending.length > 0 && !this.state.problem && !this.closed) {
        const tap = this.state.pending[0];
        if (this.deps.now() >= Date.parse(tap.expiresAt)) return this.stop("expired");
        const user = await this.deps.currentUser();
        if (this.closed || this.state.pending[0] !== tap) return;
        if (user === undefined) {
          // Can't tell who is signed in (e.g. an offline token refresh): keep the tap and retry.
          this.set({ retrying: true });
          await this.sleep(BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
          continue;
        }
        if (user?.id !== tap.target.userId) return this.stop("signedOut");
        const command = await this.command(tap);
        if (this.closed || this.state.pending[0] !== tap) return;
        if (!command) {
          // Not stored, so not sent: try storing it again.
          this.set({ retrying: true });
          await this.sleep(BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
          continue;
        }
        const result = await Promise.race([
          this.deps.send(command, user.accessToken).catch((): typeof UNKNOWN => UNKNOWN),
          this.deps.wait(SEND_TIMEOUT_MS).then((): typeof UNKNOWN => UNKNOWN),
        ]);
        if (result !== UNKNOWN && result.ok) {
          attempt = 0;
          this.sent.delete(tap.commandId);
          this.stored.delete(tap.commandId);
          const rest = this.state.pending.slice(1);
          const shown = this.state.snapshot;
          const snapshot = shown && shown.revision > result.data.snapshot.revision ? shown : result.data.snapshot;
          // Taps already queued were made before any change this ack shows from elsewhere,
          // so they go against this command's revision; once drained, the next tap is made
          // after seeing `snapshot`.
          this.base = rest.length > 0 ? result.data.appliedRevision : snapshot.revision;
          this.set({ pending: rest, retrying: false, snapshot });
          void this.save();
          continue;
        }
        const problem = result === UNKNOWN ? null : problemFor(result.error.code);
        if (problem) return this.stop(problem, problem === "auth");
        this.set({ retrying: true });
        const retryAfter = result === UNKNOWN ? null : result.error.retryAfterMs;
        await this.sleep(retryAfter ?? BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]);
        attempt += 1;
      }
    } finally {
      this.running = false;
    }
  }
}

/** Taps not yet saved for each team of the active set, to show next to the saved score. */
export function pendingPoints(state: ScoreQueueState): { team1: number; team2: number } {
  const active = state.snapshot?.activeSetId;
  let team1 = 0;
  let team2 = 0;
  for (const { intent } of state.pending) {
    if (intent.kind !== "score.delta" || intent.setId !== active) continue;
    if (intent.team === 1) team1 += intent.delta;
    else team2 += intent.delta;
  }
  return { team1, team2 };
}
