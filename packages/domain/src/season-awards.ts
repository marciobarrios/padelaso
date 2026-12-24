// Seasonal awards (MAR-239). Rules: plans/seasons-elo-awards.md, catalog
// approved 30 November 2026, thresholds approved 1 December 2026.
//
// Objective only, from a quarter's eligible matches, its standings and the
// pre-match Elo of each match. Awards never change points, ranks or Elo.
// Every award may be shared (ties) or vacant (nobody meets the rule). A
// deleted player (MAR-257) holds nothing from their deletion quarter on, as
// in the standings.
//
// Pure and deterministic. The database stores the same awards
// (group_season_awards, kept current by the projection replay); clients read
// them with getGroupSeasonAwards in @padelaso/data.

import { getEligibleMatchResult } from "./matches";
import { roundRating, type RatingEvent } from "./elo";
import type { SeasonChallenge } from "./season-challenge";
import { computeSeasons, getLocalDate, getSeasonDates, SEASON_MIN_MATCHES, sumGames, type SeasonMatch, type SeasonOptions, type SeasonStanding } from "./seasons";
import { canonicalPairIds, canonicalPairKey } from "./stats";
import type { SeasonStatus } from "./season-lifecycle";
import type { MatchId, PlayerId } from "./types";

/** Every award, in display order. */
export const SEASON_AWARD_TYPES = [
  "champion",
  "podium",
  "most_improved",
  "best_win_rate",
  "on_fire",
  "giant_killer",
  "dream_team",
  "unbeaten_week",
  "most_matches",
  "challenge_met",
] as const;

export type SeasonAwardType = (typeof SEASON_AWARD_TYPES)[number];

/** The approved thresholds. */
export const SEASON_AWARD_RULES = {
  /** Rank 1 with at least this many matches in the quarter. */
  champion: { minMatches: SEASON_MIN_MATCHES },
  /** Ranks 1 to 3, each with at least this many matches. */
  podium: { minMatches: SEASON_MIN_MATCHES, places: 3 },
  /** Largest positive Elo gain over the player's quarter matches. */
  most_improved: { minMatches: 10 },
  /** Highest wins / matches, at least one win. */
  best_win_rate: { minMatches: 15 },
  /** Longest run of consecutive wins; a draw or a loss ends it. */
  on_fire: { minStreak: 4 },
  /**
   * The win with the lowest pre-match expected score, at most maxExpected,
   * when all four players had finished calibration.
   */
  giant_killer: { maxExpected: 0.35 },
  /** Highest win rate together (then wins, then game difference), at least one win. */
  dream_team: { minMatchesTogether: 5 },
  /** Every match won in one Monday–Sunday local week of the quarter. */
  unbeaten_week: { minMatches: 3 },
  /** Most matches in the quarter; no minimum. */
  most_matches: {},
  /** Everyone who played in a season whose group challenge (MAR-778) was met; no minimum. */
  challenge_met: {},
} as const;

/** What each award records about why the player holds it. */
export interface SeasonAwardEvidence {
  champion: { rank: number; points: number; matches: number };
  podium: { rank: number; points: number; matches: number };
  most_improved: { gain: number; ratingBefore: number; ratingAfter: number; matches: number };
  best_win_rate: { wins: number; matches: number };
  on_fire: { streak: number; fromMatchId: MatchId; toMatchId: MatchId };
  giant_killer: { matchId: MatchId; expected: number; teamRating: number; opponentRating: number };
  /** Every best pair the player is in (several on a tie), by partner id. */
  dream_team: {
    partners: { partnerId: PlayerId; matches: number; wins: number; draws: number; losses: number; gameDifference: number }[];
  };
  unbeaten_week: { matches: number };
  most_matches: { matches: number };
  /** The player's own matches, and the goal the group met. */
  challenge_met: { matches: number; goal: number };
}

/** One player holding one award in one quarter. */
export type SeasonAward = {
  [K in SeasonAwardType]: {
    award: K;
    playerId: PlayerId;
    /** Monday (local YYYY-MM-DD) of the week, for unbeaten_week; otherwise null. */
    weekStart: string | null;
    evidence: SeasonAwardEvidence[K];
  };
}[SeasonAwardType];

export interface SeasonAwardsTable {
  /** e.g. "2026-Q4". */
  season: string;
  /** By award (SEASON_AWARD_TYPES order), then player id, then week. */
  awards: SeasonAward[];
}

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const awardOrder = new Map<SeasonAwardType, number>(SEASON_AWARD_TYPES.map((award, index) => [award, index]));

/** The display and storage order of a quarter's awards. */
export function compareSeasonAwards(a: SeasonAward, b: SeasonAward): number {
  return (
    awardOrder.get(a.award)! - awardOrder.get(b.award)! ||
    compareIds(a.playerId, b.playerId) ||
    compareIds(a.weekStart ?? "", b.weekStart ?? "")
  );
}

/** Every item that ties for the best by `compare` (negative: a is better). */
function best<T>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  let winners: T[] = [];
  for (const item of items) {
    const order = winners.length ? compare(item, winners[0]) : -1;
    if (order < 0) winners = [item];
    else if (order === 0) winners.push(item);
  }
  return winners;
}

/** Monday (YYYY-MM-DD) of the local week a match was played in. */
export function getWeekStart(date: string | Date, timeZone: string): string {
  const [year, month, day] = getLocalDate(date, timeZone).split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() - ((utc.getUTCDay() + 6) % 7));
  return utc.toISOString().slice(0, 10);
}

interface QuarterInput {
  standings: readonly SeasonStanding[];
  /** The quarter's eligible matches in order, with the players who count (not deleted). */
  matches: { match: SeasonMatch; players: ReadonlySet<PlayerId>; winner: "team1" | "team2" | "draw" }[];
  /** Rating events of the quarter's matches, by match. */
  events: ReadonlyMap<MatchId, readonly RatingEvent[]>;
  timeZone: string;
  /** The quarter's challenge goal, in matches; undefined without one. */
  goal: number | undefined;
}

function standingAwards(input: QuarterInput): SeasonAward[] {
  const awards: SeasonAward[] = [];
  const { standings } = input;
  for (const s of standings) {
    if (s.matches < SEASON_AWARD_RULES.podium.minMatches || s.rank > SEASON_AWARD_RULES.podium.places) continue;
    const evidence = { rank: s.rank, points: s.points, matches: s.matches };
    if (s.rank === 1) awards.push({ award: "champion", playerId: s.playerId, weekStart: null, evidence });
    awards.push({ award: "podium", playerId: s.playerId, weekStart: null, evidence });
  }
  for (const s of best(standings, (a, b) => b.matches - a.matches)) {
    awards.push({ award: "most_matches", playerId: s.playerId, weekStart: null, evidence: { matches: s.matches } });
  }
  const rated = standings.filter((s) => s.matches >= SEASON_AWARD_RULES.best_win_rate.minMatches && s.wins > 0);
  for (const s of best(rated, (a, b) => b.wins * a.matches - a.wins * b.matches)) {
    awards.push({ award: "best_win_rate", playerId: s.playerId, weekStart: null, evidence: { wins: s.wins, matches: s.matches } });
  }
  return awards;
}

function mostImproved(input: QuarterInput): SeasonAward[] {
  const range = new Map<PlayerId, { first: RatingEvent; last: RatingEvent; matches: number }>();
  for (const { match, players } of input.matches) {
    for (const event of input.events.get(match.id) ?? []) {
      if (!players.has(event.playerId)) continue;
      const entry = range.get(event.playerId);
      if (entry) {
        entry.last = event;
        entry.matches++;
      } else range.set(event.playerId, { first: event, last: event, matches: 1 });
    }
  }
  const candidates = [...range]
    .filter(([, r]) => r.matches >= SEASON_AWARD_RULES.most_improved.minMatches)
    .map(([playerId, r]) => ({
      playerId,
      // From the displayed (1-decimal) ratings, so the gain is what people see.
      gain: roundRating(r.last.ratingAfter - r.first.ratingBefore),
      ratingBefore: r.first.ratingBefore,
      ratingAfter: r.last.ratingAfter,
      matches: r.matches,
    }))
    .filter((c) => c.gain > 0);
  return best(candidates, (a, b) => b.gain - a.gain).map(({ playerId, ...evidence }) => ({
    award: "most_improved",
    playerId,
    weekStart: null,
    evidence,
  }));
}

function onFire(input: QuarterInput): SeasonAward[] {
  const longest = new Map<PlayerId, { streak: number; fromMatchId: MatchId; toMatchId: MatchId }>();
  const current = new Map<PlayerId, { streak: number; fromMatchId: MatchId }>();
  for (const { match, players, winner } of input.matches) {
    for (const team of ["team1", "team2"] as const) {
      for (const playerId of match[team]) {
        if (!players.has(playerId)) continue;
        if (winner !== team) {
          current.delete(playerId);
          continue;
        }
        const run = current.get(playerId) ?? { streak: 0, fromMatchId: match.id };
        run.streak++;
        current.set(playerId, run);
        // Strictly longer: of equal runs, the earliest is the evidence.
        if (run.streak > (longest.get(playerId)?.streak ?? 0)) {
          longest.set(playerId, { streak: run.streak, fromMatchId: run.fromMatchId, toMatchId: match.id });
        }
      }
    }
  }
  const candidates = [...longest]
    .filter(([, run]) => run.streak >= SEASON_AWARD_RULES.on_fire.minStreak)
    .map(([playerId, evidence]) => ({ playerId, evidence }));
  return best(candidates, (a, b) => b.evidence.streak - a.evidence.streak).map(({ playerId, evidence }) => ({
    award: "on_fire",
    playerId,
    weekStart: null,
    evidence,
  }));
}

function giantKiller(input: QuarterInput): SeasonAward[] {
  const upsets = input.matches.flatMap(({ match, players, winner }) => {
    const events = input.events.get(match.id) ?? [];
    // Provisional ratings are noisy: every player must have finished calibration.
    if (winner === "draw" || events.length !== 4 || events.some((e) => e.provisional)) return [];
    const winners = events.filter((e) => e.result === "win" && players.has(e.playerId));
    const expected = winners[0]?.expected;
    if (expected === undefined || expected > SEASON_AWARD_RULES.giant_killer.maxExpected) return [];
    return [{ match, winners, expected }];
  });
  // Equal lowest expectations share it; a player in several of them holds it
  // once, with their earliest such win as the evidence.
  const held = new Map<PlayerId, SeasonAward>();
  for (const { match, winners } of best(upsets, (a, b) => a.expected - b.expected)) {
    for (const e of winners) {
      if (held.has(e.playerId)) continue;
      held.set(e.playerId, {
        award: "giant_killer",
        playerId: e.playerId,
        weekStart: null,
        evidence: { matchId: match.id, expected: e.expected, teamRating: e.teamRating, opponentRating: e.opponentRating },
      });
    }
  }
  return [...held.values()];
}

function dreamTeam(input: QuarterInput): SeasonAward[] {
  type Pair = { players: [PlayerId, PlayerId]; matches: number; wins: number; draws: number; losses: number; gameDifference: number };
  const pairs = new Map<string, Pair>();
  for (const { match, players, winner } of input.matches) {
    const games = { team1: sumGames(match.sets, "team1Score"), team2: sumGames(match.sets, "team2Score") };
    for (const team of ["team1", "team2"] as const) {
      const [a, b] = match[team];
      // A pair with a deleted player is no longer a pair anyone can hold.
      if (!players.has(a) || !players.has(b)) continue;
      const key = canonicalPairKey(a, b);
      const ids = canonicalPairIds(a, b);
      let pair = pairs.get(key);
      if (!pair) pairs.set(key, (pair = { players: ids, matches: 0, wins: 0, draws: 0, losses: 0, gameDifference: 0 }));
      pair.matches++;
      if (winner === "draw") pair.draws++;
      else if (winner === team) pair.wins++;
      else pair.losses++;
      pair.gameDifference += team === "team1" ? games.team1 - games.team2 : games.team2 - games.team1;
    }
  }
  const eligible = [...pairs.values()].filter((p) => p.matches >= SEASON_AWARD_RULES.dream_team.minMatchesTogether && p.wins > 0);
  const winners = best(
    eligible,
    (a, b) => b.wins * a.matches - a.wins * b.matches || b.wins - a.wins || b.gameDifference - a.gameDifference,
  );
  // One grant per player: in two tied best pairs, they hold it once, with both partners.
  const partners = new Map<PlayerId, SeasonAwardEvidence["dream_team"]["partners"]>();
  for (const { players: [first, second], matches, wins, draws, losses, gameDifference } of winners) {
    for (const [playerId, partnerId] of [[first, second], [second, first]]) {
      let list = partners.get(playerId);
      if (!list) partners.set(playerId, (list = []));
      list.push({ partnerId, matches, wins, draws, losses, gameDifference });
    }
  }
  return [...partners].map(([playerId, list]) => ({
    award: "dream_team",
    playerId,
    weekStart: null,
    evidence: { partners: list.sort((a, b) => compareIds(a.partnerId, b.partnerId)) },
  }));
}

function unbeatenWeeks(input: QuarterInput): SeasonAward[] {
  const weeks = new Map<string, { playerId: PlayerId; weekStart: string; matches: number; lost: boolean }>();
  for (const { match, players, winner } of input.matches) {
    const weekStart = getWeekStart(match.date, input.timeZone);
    for (const team of ["team1", "team2"] as const) {
      for (const playerId of match[team]) {
        if (!players.has(playerId)) continue;
        const key = `${playerId}:${weekStart}`;
        let week = weeks.get(key);
        if (!week) weeks.set(key, (week = { playerId, weekStart, matches: 0, lost: false }));
        week.matches++;
        if (winner !== team) week.lost = true;
      }
    }
  }
  return [...weeks.values()]
    .filter((w) => !w.lost && w.matches >= SEASON_AWARD_RULES.unbeaten_week.minMatches)
    .map((w) => ({ award: "unbeaten_week", playerId: w.playerId, weekStart: w.weekStart, evidence: { matches: w.matches } }));
}

/** Everyone in the table, once the group's matches reach the season's goal (MAR-779). */
function challengeMet({ standings, matches, goal }: QuarterInput): SeasonAward[] {
  if (goal === undefined || matches.length < goal) return [];
  return standings.map((s) => ({
    award: "challenge_met",
    playerId: s.playerId,
    weekStart: null,
    evidence: { matches: s.matches, goal },
  }));
}

/**
 * Every quarter's awards, oldest first: one table per quarter with at least
 * one standing (an empty `awards` when nobody qualifies). Pass the
 * group's full match history and its Elo events (computeGroupElo or
 * getGroupElo): awards read only the pre-match expectations and the ratings
 * of the quarter's own matches, never later ones. `challenges` are the stored
 * goals (getSeasonChallenges in @padelaso/data).
 */
export function computeSeasonAwards(
  matches: readonly SeasonMatch[],
  events: readonly RatingEvent[],
  options: SeasonOptions & { challenges?: readonly SeasonChallenge[] },
): SeasonAwardsTable[] {
  const byId = new Map(matches.map((match) => [match.id, match]));
  const eventsByMatch = new Map<MatchId, RatingEvent[]>();
  for (const event of events) {
    const list = eventsByMatch.get(event.matchId);
    if (list) list.push(event);
    else eventsByMatch.set(event.matchId, [event]);
  }
  return computeSeasons(matches, options).map((table) => {
    const input: QuarterInput = {
      standings: table.standings,
      timeZone: options.timeZone,
      events: eventsByMatch,
      goal: options.challenges?.find((challenge) => challenge.season === table.season)?.goal,
      matches: table.matches.map((points) => {
        const match = byId.get(points.matchId)!;
        return {
          match,
          players: new Set(points.players.map((p) => p.playerId)),
          winner: getEligibleMatchResult(match)!,
        };
      }),
    };
    const awards = [
      ...standingAwards(input),
      ...mostImproved(input),
      ...onFire(input),
      ...giantKiller(input),
      ...dreamTeam(input),
      ...unbeatenWeeks(input),
      ...challengeMet(input),
    ].sort(compareSeasonAwards);
    return { season: table.season, awards };
  });
}

/**
 * "live": can still change hands (a logro). "final": settled (a trofeo, or an
 * unbeaten week that has ended); only an edit of its matches changes it.
 */
export type SeasonAwardState = "live" | "final";

/**
 * Whether an award is still in play. Season awards are final once the season
 * is closed. An unbeaten week is earned once its last local day in the quarter
 * has passed; like every award of a quarter that has not ended, a later edit
 * of its matches can still withdraw it without a correction record (those
 * cover ended quarters). `today` is the group's local date (getLocalDate).
 */
export function getSeasonAwardState(
  award: Pick<SeasonAward, "award" | "weekStart">,
  season: { season: string; status: SeasonStatus },
  today: string,
): SeasonAwardState {
  if (award.award !== "unbeaten_week" || !award.weekStart) return season.status === "closed" ? "final" : "live";
  const sunday = new Date(`${award.weekStart}T00:00:00Z`);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const weekEnd = sunday.toISOString().slice(0, 10);
  const quarterEnd = getSeasonDates(season.season).end;
  const lastDay = weekEnd < quarterEnd ? weekEnd : quarterEnd;
  return today > lastDay ? "final" : "live";
}

/** The awards with a minimum number of matches in the quarter. */
const MIN_MATCH_AWARDS = ["champion", "podium", "most_improved", "best_win_rate"] as const;

/** How far a player is from an award's match minimum. */
export interface SeasonAwardProgress {
  award: (typeof MIN_MATCH_AWARDS)[number];
  matches: number;
  required: number;
  met: boolean;
}

/** A player's progress toward each award with a match minimum, from their standing. */
export function getSeasonAwardProgress(standing: Pick<SeasonStanding, "matches">): SeasonAwardProgress[] {
  return MIN_MATCH_AWARDS.map((award) => {
    const required = SEASON_AWARD_RULES[award].minMatches;
    return { award, matches: standing.matches, required, met: standing.matches >= required };
  });
}
