// Group-scoped individual doubles Elo (MAR-235), with the rules approved in
// MAR-232 (plans/seasons-elo-awards.md). Ratings are derived: replaying a
// group's full eligible history gives the current rating and every rating
// change. Persisting and invalidating them on match edits is MAR-237.

import { getSetWins, validateMatchTeams } from "./matches";
import type { GroupId, Match, MatchId, PlayerId } from "./types";

export const ELO_INITIAL_RATING = 1500;
/** K once a player has completed their calibration matches. */
export const ELO_K = 32;
/** K while a player has fewer than ELO_CALIBRATION_MATCHES prior eligible matches. */
export const ELO_CALIBRATION_K = 64;
export const ELO_CALIBRATION_MATCHES = 10;

/** What the replay needs from a match. */
export type EloMatch = Pick<Match, "id" | "groupId" | "date" | "createdAt" | "team1" | "team2" | "sets"> & {
  /** False for a match known to be unfinished or void (MAR-233); it is skipped. */
  finished?: boolean;
};

export type EloOutcome = "team1" | "team2" | "draw";
export type EloResult = "win" | "draw" | "loss";

/** One player's rating change in one match. */
export interface RatingEvent {
  matchId: MatchId;
  playerId: PlayerId;
  /** When the match was played (ISO). */
  playedAt: string;
  /** 0-based position of the match in the group's eligible history. */
  sequence: number;
  team: 1 | 2;
  result: EloResult;
  /** 1 win, 0.5 draw, 0 loss. */
  actual: 1 | 0.5 | 0;
  /** Pre-match mean of the player's team and of the opponents. */
  teamRating: number;
  opponentRating: number;
  /** Chance the player's team wins, before the match (4 decimals). */
  expected: number;
  k: number;
  /** True while calibrating: fewer than 10 eligible matches before this one. */
  provisional: boolean;
  /** 1-based count of the player's eligible matches, this one included. */
  matchNumber: number;
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
}

export interface PlayerRating {
  playerId: PlayerId;
  rating: number;
  /** Eligible matches played. */
  matches: number;
  /** "Nivel en calibración": fewer than 10 eligible matches. */
  provisional: boolean;
  lastMatchId: MatchId;
}

export interface GroupElo {
  groupId: GroupId;
  /** Highest rating first, then player id. Players without eligible matches are absent. */
  ratings: PlayerRating[];
  /** Chronological; within a match, team 1 then team 2 in roster order. */
  events: RatingEvent[];
}

/** Chance that a team rated `team` beats one rated `opponents`. */
export function expectedScore(team: number, opponents: number): number {
  return 1 / (1 + 10 ** ((opponents - team) / 400));
}

/**
 * Rounds half away from zero, so a gain and the matching loss round to the
 * same magnitude. Only outputs are rounded; the replay keeps full precision.
 */
export function roundRating(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  const rounded = Math.round((Math.abs(value) * factor) * (1 + Number.EPSILON)) / factor;
  return value < 0 && rounded !== 0 ? -rounded : rounded;
}

/**
 * The result that counts for Elo, or null when the match is not eligible:
 * not two teams of two distinct players, explicitly unfinished, or no set
 * with a score. More sets won wins; equal sets won is a draw.
 */
export function eloOutcome(match: Pick<EloMatch, "team1" | "team2" | "sets" | "finished">): EloOutcome | null {
  if (match.finished === false) return null;
  if (validateMatchTeams(match.team1, match.team2)) return null;
  if (!match.sets.some((set) => set.team1Score + set.team2Score > 0)) return null;
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  if (team1Wins === team2Wins) return "draw";
  return team1Wins > team2Wins ? "team1" : "team2";
}

/**
 * Microseconds since the epoch. Postgres stores timestamps to the microsecond
 * and orders by them; Date.parse alone would drop the last three digits.
 */
function time(value: string | Date): number {
  if (value instanceof Date) return value.getTime() * 1000;
  const fraction = /:\d{2}\.(\d+)/.exec(value)?.[1] ?? "";
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
}
const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Played date, then recording time, then id: deterministic for same-day matches. */
function chronological(matches: Iterable<EloMatch>) {
  return [...matches]
    .map((match) => ({ match, playedAt: time(match.date), recordedAt: time(match.createdAt) }))
    .sort((a, b) => a.playedAt - b.playedAt || a.recordedAt - b.recordedAt || compareIds(a.match.id, b.match.id));
}

interface PlayerState {
  rating: number;
  matches: number;
  lastMatchId: MatchId;
}

/**
 * Replays a group's eligible matches in chronological order. Matches of other
 * groups are ignored and a repeated match id is applied once, so the result
 * depends only on the group's set of matches, never on input order.
 */
export function computeGroupElo(groupId: GroupId, matches: readonly EloMatch[]): GroupElo {
  const unique = new Map<MatchId, EloMatch>();
  for (const match of matches) {
    if (match.groupId === groupId && !unique.has(match.id)) unique.set(match.id, match);
  }

  const players = new Map<PlayerId, PlayerState>();
  const events: RatingEvent[] = [];
  const rating = (id: PlayerId) => players.get(id)?.rating ?? ELO_INITIAL_RATING;
  const mean = (team: PlayerId[]) => (rating(team[0]) + rating(team[1])) / 2;
  let sequence = 0;

  for (const { match, playedAt: playedTime } of chronological(unique.values())) {
    const outcome = eloOutcome(match);
    if (!outcome) continue;
    const teams = { 1: mean(match.team1), 2: mean(match.team2) } as const;
    const playedAt = new Date(Math.floor(playedTime / 1000)).toISOString();

    // Expectations come from pre-match ratings; apply deltas only afterwards.
    const changes = ([1, 2] as const).flatMap((team) => {
      const own = teams[team];
      const opponents = teams[team === 1 ? 2 : 1];
      const expected = expectedScore(own, opponents);
      const result: EloResult = outcome === "draw" ? "draw" : outcome === `team${team}` ? "win" : "loss";
      const actual = result === "win" ? 1 : result === "draw" ? 0.5 : 0;
      return (team === 1 ? match.team1 : match.team2).map((playerId) => {
        const prior = players.get(playerId)?.matches ?? 0;
        const provisional = prior < ELO_CALIBRATION_MATCHES;
        const k = provisional ? ELO_CALIBRATION_K : ELO_K;
        const before = rating(playerId);
        const after = before + k * (actual - expected);
        const event: RatingEvent = {
          matchId: match.id,
          playerId,
          playedAt,
          sequence,
          team,
          result,
          actual,
          teamRating: roundRating(own),
          opponentRating: roundRating(opponents),
          expected: roundRating(expected, 4),
          k,
          provisional,
          matchNumber: prior + 1,
          ratingBefore: roundRating(before),
          ratingAfter: roundRating(after),
          delta: roundRating(after - before),
        };
        return { playerId, after, event };
      });
    });

    for (const { playerId, after, event } of changes) {
      players.set(playerId, { rating: after, matches: event.matchNumber, lastMatchId: match.id });
      events.push(event);
    }
    sequence++;
  }

  const table: PlayerRating[] = [...players].map(([playerId, state]) => ({
    playerId,
    rating: roundRating(state.rating),
    matches: state.matches,
    provisional: state.matches < ELO_CALIBRATION_MATCHES,
    lastMatchId: state.lastMatchId,
  }));
  table.sort((a, b) => b.rating - a.rating || compareIds(a.playerId, b.playerId));
  return { groupId, ratings: table, events };
}

/** One player's rating changes, oldest first. */
export function playerRatingHistory(events: readonly RatingEvent[], playerId: PlayerId): RatingEvent[] {
  return events.filter((event) => event.playerId === playerId);
}
