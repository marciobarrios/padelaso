import { EVENT_CONFIGS } from "./events";
import type { MatchSet, Player, PlayerId } from "./types";

export function getSetWins(sets: readonly MatchSet[]) {
  let team1Wins = 0;
  let team2Wins = 0;
  for (const set of sets) {
    if (set.team1Score > set.team2Score) team1Wins++;
    else if (set.team2Score > set.team1Score) team2Wins++;
  }
  return { team1Wins, team2Wins };
}

/** What deciding a competitive result reads from a match. A full `Match` fits. */
export interface ResultMatch {
  team1: readonly PlayerId[];
  team2: readonly PlayerId[];
  sets: readonly MatchSet[];
  /** False for a match known to be unfinished; it never counts. Missing means finished. */
  finished?: boolean;
  /**
   * When the match finished, as loaded from the database. Null while it is
   * scored live, so it never counts. Missing (older data) means finished.
   */
  finishedAt?: string | Date | null;
}

/**
 * The result of a match that counts for competition (season points, Elo), or
 * null when it does not: unfinished (`finished` false or `finishedAt` null), not two teams of two distinct players, or
 * no set with a score. More sets won wins; equal sets won is a draw (games
 * never break a set tie), whatever the format. Rules approved for MAR-232.
 */
export function getEligibleMatchResult(match: ResultMatch): "team1" | "team2" | "draw" | null {
  if (match.finished === false || match.finishedAt === null) return null;
  if (validateMatchTeams(match.team1, match.team2)) return null;
  if (!match.sets.some((set) => set.team1Score + set.team2Score > 0)) return null;
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  if (team1Wins === team2Wins) return "draw";
  return team1Wins > team2Wins ? "team1" : "team2";
}

export const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** What chronological ordering reads from a match. A full `Match` fits. */
export interface ChronologicalMatch {
  id: string;
  /** When the match was played. */
  date: string | Date;
  /** Recording time; missing means the played date. */
  createdAt?: string | Date;
}

/**
 * Microseconds since the epoch. Postgres stores timestamps to the microsecond
 * and orders by them; Date.parse alone would drop the last three digits.
 */
export function toMicros(value: string | Date): number {
  if (value instanceof Date) return value.getTime() * 1000;
  const fraction = /:\d{2}\.(\d+)/.exec(value)?.[1] ?? "";
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
}

/**
 * Played date, then recording time, then id, to the microsecond: the replay
 * order shared by season standings and Elo (MAR-251). Parses each date once.
 */
export function sortChronologically<T extends ChronologicalMatch>(matches: Iterable<T>): T[] {
  return [...matches]
    .map((match) => ({ match, played: toMicros(match.date), recorded: toMicros(match.createdAt ?? match.date) }))
    .sort((a, b) => a.played - b.played || a.recorded - b.recorded || compareIds(a.match.id, b.match.id))
    .map(({ match }) => match);
}

export function buildPlayerMap(players: Player[]): Map<PlayerId, Player> {
  return new Map(players.map((player) => [player.id, player]));
}

export function applyScoreDelta(
  sets: MatchSet[],
  team: 1 | 2,
  delta: number,
): MatchSet[] {
  const base = sets.length ? sets : [{ team1Score: 0, team2Score: 0 }];
  const last = base.length - 1;
  const field = team === 1 ? "team1Score" : "team2Score";

  return base.map((set, index) =>
    index === last
      ? { ...set, [field]: Math.max(0, set[field] + delta) }
      : set,
  );
}

// ---------- Recording a finished match ----------
// The create_match and update_match database functions enforce the same rules,
// so keep supabase/migrations/*_create_match.sql and *_update_match.sql in step
// with these values, and the user-facing rules on padelaso.com/assistants
// (apps/marketing/src/app/assistants/page.tsx). MAX_SET_SCORE also caps every
// other write: the matches table, live scoring and native commands
// (supabase/migrations/*_cap_set_scores.sql, MAR-259).
export const MAX_RECORDED_SETS = 5;
export const MAX_SET_SCORE = 99;
export const MAX_RECORDED_EVENTS = 50;

export interface MatchDraft {
  team1: PlayerId[];
  team2: PlayerId[];
  sets: MatchSet[];
  events?: { playerId: PlayerId; type: string }[];
}

export interface MatchDraftIssue {
  code: "INVALID_TEAMS" | "INVALID_SETS" | "INVALID_EVENTS";
  message: string;
}

const RECORDABLE_EVENT_TYPES: ReadonlySet<string> = new Set(EVENT_CONFIGS.map((event) => event.type));

const isScore = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_SET_SCORE;

/**
 * Two teams of two distinct players. The team rule of validateMatchDraft, also
 * used alone when a correction changes only the teams (update_match).
 */
export function validateMatchTeams(team1: readonly PlayerId[], team2: readonly PlayerId[]): MatchDraftIssue | null {
  if (team1.length !== 2 || team2.length !== 2) {
    return { code: "INVALID_TEAMS", message: "Each team must have exactly two players." };
  }
  if (new Set([...team1, ...team2]).size !== 4) {
    return { code: "INVALID_TEAMS", message: "A match needs four different players." };
  }
  return null;
}

/** Why a match's sets can't be recorded, as a code and the set number (from 1) for the app's own words. */
export type MatchSetsProblem =
  | { problem: "count" }
  | { problem: "score"; set: number }
  | { problem: "empty"; set: number };

/** The first reason these sets can't be recorded, or null: the rule of validateMatchSets. */
export function matchSetsProblem(sets: readonly MatchSet[]): MatchSetsProblem | null {
  if (sets.length < 1 || sets.length > MAX_RECORDED_SETS) return { problem: "count" };
  for (const [index, set] of sets.entries()) {
    if (!isScore(set.team1Score) || !isScore(set.team2Score)) return { problem: "score", set: index + 1 };
    if (set.team1Score === 0 && set.team2Score === 0) return { problem: "empty", set: index + 1 };
  }
  return null;
}

/**
 * 1 to 5 played sets with whole scores. The set rule of validateMatchDraft,
 * also used alone when a correction changes only the score (update_match).
 */
export function validateMatchSets(sets: MatchSet[]): MatchDraftIssue | null {
  const issue = matchSetsProblem(sets);
  if (!issue) return null;
  const message =
    issue.problem === "count"
      ? `A match has between 1 and ${MAX_RECORDED_SETS} sets.`
      : issue.problem === "score"
        ? `Set ${issue.set}: scores must be whole numbers from 0 to ${MAX_SET_SCORE}.`
        : `Set ${issue.set} has no score. Remove sets that were not played.`;
  return { code: "INVALID_SETS", message };
}

/**
 * Checks a finished match before it is recorded: two teams of two distinct
 * players, 1 to 5 played sets, and events only for players in the match with a
 * current (not retired) event type. Returns the first problem, or null.
 */
export function validateMatchDraft(draft: MatchDraft): MatchDraftIssue | null {
  const players = [...draft.team1, ...draft.team2];
  const issue = validateMatchTeams(draft.team1, draft.team2) ?? validateMatchSets(draft.sets);
  if (issue) return issue;

  const events = draft.events ?? [];
  if (events.length > MAX_RECORDED_EVENTS) {
    return { code: "INVALID_EVENTS", message: `A match can have at most ${MAX_RECORDED_EVENTS} events.` };
  }
  for (const event of events) {
    if (!players.includes(event.playerId)) {
      return { code: "INVALID_EVENTS", message: "Every event must belong to one of the match's four players." };
    }
    if (!RECORDABLE_EVENT_TYPES.has(event.type)) {
      return { code: "INVALID_EVENTS", message: `Unknown event type: ${event.type}.` };
    }
  }
  return null;
}

// ---------- A match's teams, as players see them ----------

/** What a team slot shows of a player; a full `Player` fits. */
export type TeamSlotPlayer = Pick<Player, "id" | "name" | "emoji">;

export interface MatchTeamSlot<P extends TeamSlotPlayer = Player> {
  id: PlayerId | null;
  player: P | null;
}

/**
 * Matches are created as two-player teams. Player deletion removes the player
 * ID from the stored team, so pad shortened teams with an explicit historical
 * placeholder instead of presenting them as one-player matches.
 *
 * Missing player records are handled the same way for older rows that still
 * contain an ID whose player no longer exists.
 */
export function getMatchTeamSlots<P extends TeamSlotPlayer = Player>(
  team: readonly PlayerId[],
  playerMap: ReadonlyMap<PlayerId, P>,
): MatchTeamSlot<P>[] {
  const slots: MatchTeamSlot<P>[] = team.map((id) => ({
    id,
    player: playerMap.get(id) ?? null,
  }));

  while (slots.length < 2) {
    slots.push({ id: null, player: null });
  }

  return slots;
}

/** «Ana · Luis»; `deletedLabel` (`common.deletedPlayer`) stands in for a deleted player. */
export function getMatchTeamLabel(slots: readonly MatchTeamSlot<TeamSlotPlayer>[], deletedLabel: string): string {
  return slots
    .map(({ player }) => player?.name ?? deletedLabel)
    .join(" · ");
}
