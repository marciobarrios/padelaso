// Pure, so node tests can run it (tests/score-queue.test.mjs). No React, no Supabase.
import type { NativeAcknowledgement, NativeCommand, NativeError, NativeSnapshot } from "@padelaso/data/contracts";
import type { ScoringTarget } from "./live-match-target";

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
 * Kept in memory only; keeping it across restarts is MAR-570.
 */

export type ScoreIntent =
  | { kind: "score.delta"; setId: string; team: 1 | 2; delta: 1 | -1 }
  | { kind: "score.correct"; setId: string; score: { team1Score: number; team2Score: number } }
  | { kind: "set.create"; afterSetId: string | null; setId: string };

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
  send(command: NativeCommand): Promise<SendResult>;
  /** The signed-in user now, null when signed out, undefined when it can't tell (offline refresh). */
  currentUserId(): Promise<string | null | undefined>;
  now(): number;
  uuid(): string;
  wait(ms: number): Promise<void>;
  clientId: string;
  /** Strictly increasing for this client. */
  nextSequence(): number;
};

/** A request that hasn't answered by then is an unknown outcome. */
export const SEND_TIMEOUT_MS = 10_000;
/** The server accepts up to 24 hours; a tap that old isn't worth sending. */
export const TAP_LIFETIME_MS = 60 * 60 * 1000;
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

export class ScoreQueue {
  private state: ScoreQueueState = {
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
  private running = false;
  private wake: (() => void) | null = null;
  private listeners = new Set<() => void>();

  readonly matchId: string;
  private readonly deps: ScoreQueueDeps;

  constructor(matchId: string, deps: ScoreQueueDeps) {
    this.matchId = matchId;
    this.deps = deps;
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
   * no score yet, the queue stopped on a problem, or a correction or new set
   * comes while taps are pending.
   */
  tap(target: ScoringTarget, intent: ScoreIntent): boolean {
    const { snapshot, pending, problem, awaitingSnapshot } = this.state;
    if (!snapshot || problem || awaitingSnapshot || target.matchId !== this.matchId) return false;
    if (intent.kind !== "score.delta" && pending.length > 0) return false;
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
    void this.pump();
  }

  private stop(problem: ScoreProblem, keep = false) {
    if (!keep) {
      for (const tap of this.state.pending) this.sent.delete(tap.commandId);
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
  }

  private command(tap: PendingTap): NativeCommand {
    const frozen = this.sent.get(tap.commandId);
    if (frozen) return frozen;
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
      while (this.state.pending.length > 0 && !this.state.problem) {
        const tap = this.state.pending[0];
        const userId = await this.deps.currentUserId();
        if (userId === undefined) {
          // Can't tell who is signed in (e.g. an offline token refresh): keep the tap and retry.
          this.set({ retrying: true });
          await this.sleep(BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]);
          continue;
        }
        if (userId !== tap.target.userId) return this.stop("signedOut");
        if (this.deps.now() >= Date.parse(tap.expiresAt)) return this.stop("expired");
        const command = this.command(tap);
        const result = await Promise.race([
          this.deps.send(command).catch((): typeof UNKNOWN => UNKNOWN),
          this.deps.wait(SEND_TIMEOUT_MS).then((): typeof UNKNOWN => UNKNOWN),
        ]);
        if (result !== UNKNOWN && result.ok) {
          attempt = 0;
          this.sent.delete(tap.commandId);
          const rest = this.state.pending.slice(1);
          const shown = this.state.snapshot;
          const snapshot = shown && shown.revision > result.data.snapshot.revision ? shown : result.data.snapshot;
          // Taps already queued were made before any change this ack shows from elsewhere,
          // so they go against this command's revision; once drained, the next tap is made
          // after seeing `snapshot`.
          this.base = rest.length > 0 ? result.data.appliedRevision : snapshot.revision;
          this.set({ pending: rest, retrying: false, snapshot });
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
