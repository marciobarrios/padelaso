// Quarterly season points and standings (MAR-234). The rules were approved
// on 30 November 2026 and are recorded in plans/seasons-elo-awards.md:
//
// - Eligible: explicitly finished (legacy rows count as finished), two teams
//   of two distinct players, at least one set with a score.
// - More sets won wins; equal sets won is a draw. Games never break a set tie.
//   One match is one result, whatever its format.
// - Every player in the match scores 3 for a win, 2 for a draw, 1 for a loss.
//   Uncapped; events and MVP votes never add points.
// - Season = calendar quarter in the group's timezone; each starts at zero.
// - Rank by points, then wins, then total game difference. A remaining exact
//   tie shares the rank (1, 1, 3): tied leaders are co-champions.
//
// Pure and deterministic so web, native and MCP produce identical tables from
// the same matches.
import { getSetWins, validateMatchTeams } from "./matches";
import type { MatchId, MatchSet, PlayerId } from "./types";

/** Season points for each player in a match. */
export const SEASON_POINTS = { win: 3, draw: 2, loss: 1 } as const;

/**
 * Matches in a quarter a player needs to be champion or on the podium. Players
 * below it still appear in the table, ranked normally.
 */
export const SEASON_MIN_MATCHES = 6;

/** Timezone for groups created before groups had one. */
export const DEFAULT_SEASON_TIME_ZONE = "Europe/Madrid";

/** What the engine reads from a match. A full `Match` fits. */
export interface SeasonMatch {
  id: MatchId;
  /** When the match was played. */
  date: string | Date;
  /** Recording time; breaks ties between matches with the same date. */
  createdAt?: string | Date;
  team1: readonly PlayerId[];
  team2: readonly PlayerId[];
  sets: readonly MatchSet[];
  /** False for a match known to be unfinished; it scores nothing. Missing means finished. */
  finished?: boolean;
}

export type SeasonMatchResult = "team1" | "team2" | "draw";
export type SeasonOutcome = keyof typeof SEASON_POINTS;

/** The result that scores, or null when the match is not eligible. */
export function getSeasonMatchResult(match: SeasonMatch): SeasonMatchResult | null {
  if (match.finished === false) return null;
  if (validateMatchTeams([...match.team1], [...match.team2])) return null;
  if (!match.sets.some((set) => set.team1Score + set.team2Score > 0)) return null;
  const { team1Wins, team2Wins } = getSetWins([...match.sets]);
  if (team1Wins === team2Wins) return "draw";
  return team1Wins > team2Wins ? "team1" : "team2";
}

const toMs = (value: string | Date) => (value instanceof Date ? value.getTime() : Date.parse(value));

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function localYearMonth(date: string | Date, timeZone: string): [number, number] {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" });
    dateFormatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(toMs(date));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return [part("year"), part("month")];
}

/** The calendar quarter, in the group's timezone, a match belongs to, e.g. "2026-Q4". */
export function getSeasonKey(date: string | Date, timeZone: string): string {
  const [year, month] = localYearMonth(date, timeZone);
  return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
}

/** First and last local calendar day (YYYY-MM-DD) of a season such as "2026-Q4". */
export function getSeasonDates(season: string): { start: string; end: string } {
  const match = /^(\d{4})-Q([1-4])$/.exec(season);
  if (!match) throw new Error(`Invalid season: ${season}`);
  const year = Number(match[1]);
  const firstMonth = (Number(match[2]) - 1) * 3;
  const pad = (n: number) => String(n).padStart(2, "0");
  // Day 0 of the following month is the last day of the quarter's last month.
  const lastDay = new Date(Date.UTC(year, firstMonth + 3, 0)).getUTCDate();
  return {
    start: `${year}-${pad(firstMonth + 1)}-01`,
    end: `${year}-${pad(firstMonth + 3)}-${pad(lastDay)}`,
  };
}

/** Date, then recording time, then id. */
function compareChronologically(a: SeasonMatch, b: SeasonMatch): number {
  return (
    toMs(a.date) - toMs(b.date) ||
    toMs(a.createdAt ?? a.date) - toMs(b.createdAt ?? b.date) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export interface SeasonStanding {
  playerId: PlayerId;
  /** 1-based; an exact tie on points, wins and game difference shares the rank. */
  rank: number;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  /** Wins / matches, 0 to 1. */
  winRate: number;
  gamesFor: number;
  gamesAgainst: number;
  /** Total game difference; the third tie-break. */
  gameDifference: number;
  /** Game difference per match, for display only; never used to rank. */
  gameDifferencePerMatch: number;
  /** Points behind the nearest player ranked above; 0 when level on points; null for the leaders. */
  pointsToNextPosition: number | null;
  /** At least SEASON_MIN_MATCHES matches this season. */
  meetsMinimum: boolean;
}

export interface SeasonMatchPlayer {
  playerId: PlayerId;
  outcome: SeasonOutcome;
  /** Points this match added. */
  points: number;
  /** Season points after this match. */
  totalPoints: number;
  /** Rank before the match; null for the player's first match of the season. */
  rankBefore: number | null;
  rankAfter: number;
  /** rankBefore - rankAfter: positive moved up, negative moved down; null for a first match. */
  rankDelta: number | null;
}

export interface SeasonMatchPoints {
  matchId: MatchId;
  /** Team 1 first, in the match's player order. */
  players: SeasonMatchPlayer[];
}

export interface SeasonTable {
  /** e.g. "2026-Q4". */
  season: string;
  standings: SeasonStanding[];
  /** Rank 1 players: more than one means co-champions. */
  leaders: PlayerId[];
  /** Every eligible match of the season, chronologically. */
  matches: SeasonMatchPoints[];
  metrics: {
    /** Eligible matches counted. */
    matches: number;
    /** Matches dated in the season that scored nothing (unfinished, void or invalid). */
    excludedMatches: number;
    draws: number;
    players: number;
    /** Points awarded to all players. */
    points: number;
  };
}

interface Tally {
  playerId: PlayerId;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  gamesFor: number;
  gamesAgainst: number;
}

const compareTallies = (a: Tally, b: Tally) =>
  b.points - a.points ||
  b.wins - a.wins ||
  b.gamesFor - b.gamesAgainst - (a.gamesFor - a.gamesAgainst);

/** Sorted tallies with shared ranks; player id orders exact ties for a stable output. */
function rankTallies(tallies: Iterable<Tally>): { tally: Tally; rank: number }[] {
  const sorted = [...tallies].sort(
    (a, b) => compareTallies(a, b) || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0),
  );
  const ranked: { tally: Tally; rank: number }[] = [];
  sorted.forEach((tally, index) => {
    const previous = ranked[index - 1];
    const rank = previous && compareTallies(previous.tally, tally) === 0 ? previous.rank : index + 1;
    ranked.push({ tally, rank });
  });
  return ranked;
}

const rankMap = (tallies: Iterable<Tally>) =>
  new Map(rankTallies(tallies).map(({ tally, rank }) => [tally.playerId, rank]));

const sumGames = (sets: readonly MatchSet[], team: "team1Score" | "team2Score") =>
  sets.reduce((sum, set) => sum + set[team], 0);

/** Standings for one season from already sorted matches of that season. */
function buildTable(season: string, sortedMatches: readonly SeasonMatch[]): SeasonTable {
  const tallies = new Map<PlayerId, Tally>();
  const matchPoints: SeasonMatchPoints[] = [];
  let excludedMatches = 0;
  let draws = 0;

  for (const match of sortedMatches) {
    const result = getSeasonMatchResult(match);
    if (!result) {
      excludedMatches++;
      continue;
    }
    if (result === "draw") draws++;
    const ranksBefore = rankMap(tallies.values());
    const games1 = sumGames(match.sets, "team1Score");
    const games2 = sumGames(match.sets, "team2Score");
    const entries = [
      ...match.team1.map((playerId) => ({ playerId, team: "team1" as const })),
      ...match.team2.map((playerId) => ({ playerId, team: "team2" as const })),
    ];
    const outcomes = entries.map(({ playerId, team }) => {
      const outcome: SeasonOutcome = result === "draw" ? "draw" : result === team ? "win" : "loss";
      const tally = tallies.get(playerId) ?? {
        playerId,
        matches: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        gamesFor: 0,
        gamesAgainst: 0,
      };
      tally.matches++;
      if (outcome === "win") tally.wins++;
      else if (outcome === "draw") tally.draws++;
      else tally.losses++;
      tally.points += SEASON_POINTS[outcome];
      tally.gamesFor += team === "team1" ? games1 : games2;
      tally.gamesAgainst += team === "team1" ? games2 : games1;
      tallies.set(playerId, tally);
      return { playerId, outcome };
    });
    const ranksAfter = rankMap(tallies.values());
    matchPoints.push({
      matchId: match.id,
      players: outcomes.map(({ playerId, outcome }) => {
        const rankBefore = ranksBefore.get(playerId) ?? null;
        const rankAfter = ranksAfter.get(playerId)!;
        return {
          playerId,
          outcome,
          points: SEASON_POINTS[outcome],
          totalPoints: tallies.get(playerId)!.points,
          rankBefore,
          rankAfter,
          rankDelta: rankBefore === null ? null : rankBefore - rankAfter,
        };
      }),
    });
  }

  const ranked = rankTallies(tallies.values());
  const standings = ranked.map(({ tally, rank }): SeasonStanding => {
    const above = ranked.filter((entry) => entry.rank < rank).at(-1);
    const gameDifference = tally.gamesFor - tally.gamesAgainst;
    return {
      playerId: tally.playerId,
      rank,
      matches: tally.matches,
      wins: tally.wins,
      draws: tally.draws,
      losses: tally.losses,
      points: tally.points,
      winRate: tally.wins / tally.matches,
      gamesFor: tally.gamesFor,
      gamesAgainst: tally.gamesAgainst,
      gameDifference,
      gameDifferencePerMatch: gameDifference / tally.matches,
      pointsToNextPosition: above ? above.tally.points - tally.points : null,
      meetsMinimum: tally.matches >= SEASON_MIN_MATCHES,
    };
  });

  return {
    season,
    standings,
    leaders: standings.filter((standing) => standing.rank === 1).map((standing) => standing.playerId),
    matches: matchPoints,
    metrics: {
      matches: matchPoints.length,
      excludedMatches,
      draws,
      players: standings.length,
      points: standings.reduce((sum, standing) => sum + standing.points, 0),
    },
  };
}

export interface SeasonOptions {
  /** The group's IANA timezone; quarters follow its calendar. */
  timeZone: string;
}

/**
 * Every season with at least one eligible match, oldest first. Each starts at
 * zero. Pass the group's full match history: the engine never pages.
 */
export function computeSeasons(matches: readonly SeasonMatch[], options: SeasonOptions): SeasonTable[] {
  const bySeason = new Map<string, SeasonMatch[]>();
  for (const match of [...matches].sort(compareChronologically)) {
    const key = getSeasonKey(match.date, options.timeZone);
    const list = bySeason.get(key);
    if (list) list.push(match);
    else bySeason.set(key, [match]);
  }
  return [...bySeason]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([season, seasonMatches]) => buildTable(season, seasonMatches))
    .filter((table) => table.metrics.matches > 0);
}

/** Standings for one season (e.g. "2026-Q4"); matches from other quarters are ignored. */
export function computeSeasonStandings(
  matches: readonly SeasonMatch[],
  options: SeasonOptions & { season: string },
): SeasonTable {
  const seasonMatches = matches
    .filter((match) => getSeasonKey(match.date, options.timeZone) === options.season)
    .sort(compareChronologically);
  return buildTable(options.season, seasonMatches);
}
