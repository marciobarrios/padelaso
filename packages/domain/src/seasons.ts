// Quarterly season points and standings (MAR-234). The rules were approved
// on 30 November 2026 and are recorded in plans/seasons-elo-awards.md:
//
// - Only eligible matches count (getEligibleMatchResult): finished (legacy
//   rows count as finished), two teams of two distinct players, a scored set.
//   More sets won wins; equal sets won is a draw. One match, one result.
// - Every player in the match scores 3 for a win, 2 for a draw, 1 for a loss.
//   Uncapped; events and MVP votes never add points.
// - Season = calendar quarter in the group's timezone; each starts at zero.
// - Rank by points, then wins, then total game difference. A remaining exact
//   tie shares the rank (1, 1, 3): tied leaders are co-champions.
// - A deleted player (MAR-257) is left out of the quarter they were deleted in
//   and every later one; their matches still count for the other players.
//
// Pure and deterministic so web, native and MCP produce identical tables from
// the same matches.
import { compareIds, getEligibleMatchResult, sortChronologically, type ResultMatch } from "./matches";
import type { MatchId, MatchSet, PlayerId } from "./types";

/** Season points for each player in a match. */
export const SEASON_POINTS = { win: 3, draw: 2, loss: 1 } as const;

/**
 * Matches in a quarter a player needs to be champion or on the podium. Players
 * below it still appear in the table, ranked normally.
 */
export const SEASON_MIN_MATCHES = 6;

/** What the engine reads from a match. A full `Match` fits. */
export interface SeasonMatch extends ResultMatch {
  id: MatchId;
  /** When the match was played. */
  date: string | Date;
  /** Recording time; breaks ties between matches with the same date. */
  createdAt?: string | Date;
}

export type SeasonOutcome = keyof typeof SEASON_POINTS;

const toMs = (value: string | Date) => (value instanceof Date ? value.getTime() : Date.parse(value));

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day (YYYY-MM-DD) of an instant in the group's timezone. */
export function getLocalDate(date: string | Date, timeZone: string): string {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dateFormatters.set(timeZone, formatter);
  }
  // Assemble from parts: some runtimes (Hermes on native) do not format en-CA as YYYY-MM-DD.
  const parts = formatter.formatToParts(toMs(date));
  const part = (type: "year" | "month" | "day") => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * Date format options that add the year to a day from an earlier calendar year
 * in `timeZone`, and nothing to this year's days: spread them into the format.
 */
export function yearIfEarlier(date: string | Date, timeZone: string, now = new Date()): { year?: "numeric" } {
  const year = (value: string | Date) => Number(getLocalDate(value, timeZone).slice(0, 4));
  return year(date) < year(now) ? { year: "numeric" } : {};
}

/** A season's key, e.g. "2026-Q4": what standings tables are keyed by. */
export function seasonKeyOf(season: { year: number; quarter: number }): string {
  return `${season.year}-Q${season.quarter}`;
}

/** The calendar quarter, in the group's timezone, a match belongs to, e.g. "2026-Q4". */
export function getSeasonKey(date: string | Date, timeZone: string): string {
  const [year, month] = getLocalDate(date, timeZone).split("-").map(Number);
  return seasonKeyOf({ year, quarter: Math.floor((month - 1) / 3) + 1 });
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

/** A player's counted results in one season. */
export type SeasonTally = Pick<
  SeasonStanding,
  "playerId" | "matches" | "wins" | "draws" | "losses" | "points" | "gamesFor" | "gamesAgainst"
>;

const newTally = (playerId: PlayerId): SeasonTally => ({
  playerId,
  matches: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  points: 0,
  gamesFor: 0,
  gamesAgainst: 0,
});

const gameDifference = (tally: SeasonTally) => tally.gamesFor - tally.gamesAgainst;

const compareTallies = (a: SeasonTally, b: SeasonTally) =>
  b.points - a.points || b.wins - a.wins || gameDifference(b) - gameDifference(a);

/** Sorted tallies with shared ranks; player id orders exact ties for a stable output. */
function rankTallies(tallies: Iterable<SeasonTally>): { tally: SeasonTally; rank: number }[] {
  let previous: { tally: SeasonTally; rank: number } | undefined;
  return [...tallies]
    .sort((a, b) => compareTallies(a, b) || compareIds(a.playerId, b.playerId))
    .map((tally, index) => {
      const rank = previous && compareTallies(previous.tally, tally) === 0 ? previous.rank : index + 1;
      previous = { tally, rank };
      return previous;
    });
}

const rankMap = (tallies: Iterable<SeasonTally>) =>
  new Map(rankTallies(tallies).map(({ tally, rank }) => [tally.playerId, rank]));

export const sumGames = (sets: readonly MatchSet[], team: "team1Score" | "team2Score") =>
  sets.reduce((sum, set) => sum + set[team], 0);

/** A season's table without its match timeline: what the database stores (MAR-253). */
export type SeasonStandingsTable = Pick<SeasonTable, "season" | "standings" | "leaders">;

/**
 * A season's standings from its ranked tallies, in rank order then player id
 * (ties share a rank). Shared by the engine and the stored projection reader.
 */
export function standingsTable(season: string, ranked: readonly { tally: SeasonTally; rank: number }[]): SeasonStandingsTable {
  const standings = ranked.map(({ tally, rank }): SeasonStanding => {
    // A rank is its tie group's first index + 1, so the entry just before the
    // group is the nearest one ranked above.
    const above = ranked[rank - 2];
    return {
      ...tally,
      rank,
      winRate: tally.wins / tally.matches,
      gameDifference: gameDifference(tally),
      gameDifferencePerMatch: gameDifference(tally) / tally.matches,
      pointsToNextPosition: above ? above.tally.points - tally.points : null,
      meetsMinimum: tally.matches >= SEASON_MIN_MATCHES,
    };
  });
  return {
    season,
    standings,
    leaders: standings.filter((standing) => standing.rank === 1).map((standing) => standing.playerId),
  };
}

/** Standings for one season from its matches, already in chronological order. */
function buildTable(
  season: string,
  sortedMatches: readonly SeasonMatch[],
  excluded: ReadonlySet<PlayerId>,
): SeasonTable {
  const tallies = new Map<PlayerId, SeasonTally>();
  const matchPoints: SeasonMatchPoints[] = [];
  let ranks = new Map<PlayerId, number>();
  let excludedMatches = 0;
  let draws = 0;

  for (const match of sortedMatches) {
    const result = getEligibleMatchResult(match);
    if (!result) {
      excludedMatches++;
      continue;
    }
    if (result === "draw") draws++;
    const games = { team1: sumGames(match.sets, "team1Score"), team2: sumGames(match.sets, "team2Score") };
    const entries = [
      ...match.team1.map((playerId) => ({ playerId, team: "team1" as const, other: "team2" as const })),
      ...match.team2.map((playerId) => ({ playerId, team: "team2" as const, other: "team1" as const })),
    ].filter(({ playerId }) => !excluded.has(playerId));
    const outcomes = entries.map(({ playerId, team, other }) => {
      const outcome: SeasonOutcome = result === "draw" ? "draw" : result === team ? "win" : "loss";
      let tally = tallies.get(playerId);
      if (!tally) tallies.set(playerId, (tally = newTally(playerId)));
      tally.matches++;
      if (outcome === "win") tally.wins++;
      else if (outcome === "draw") tally.draws++;
      else tally.losses++;
      tally.points += SEASON_POINTS[outcome];
      tally.gamesFor += games[team];
      tally.gamesAgainst += games[other];
      return { tally, outcome };
    });
    const ranksBefore = ranks;
    ranks = rankMap(tallies.values());
    matchPoints.push({
      matchId: match.id,
      players: outcomes.map(({ tally, outcome }) => {
        const rankBefore = ranksBefore.get(tally.playerId) ?? null;
        const rankAfter = ranks.get(tally.playerId)!;
        return {
          playerId: tally.playerId,
          outcome,
          points: SEASON_POINTS[outcome],
          totalPoints: tally.points,
          rankBefore,
          rankAfter,
          rankDelta: rankBefore === null ? null : rankBefore - rankAfter,
        };
      }),
    });
  }

  const { standings, leaders } = standingsTable(season, rankTallies(tallies.values()));

  return {
    season,
    standings,
    leaders,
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
  /**
   * Deleted players and when they were deleted (players.deleted_at). Each is
   * left out of that quarter's table and every later one (MAR-257).
   */
  deletedPlayers?: ReadonlyMap<PlayerId, string | Date>;
}

/** Season key each deleted player was deleted in. */
const deletionSeasons = (options: SeasonOptions) =>
  [...(options.deletedPlayers ?? [])].map(([playerId, deletedAt]) => ({
    playerId,
    season: getSeasonKey(deletedAt, options.timeZone),
  }));

/** Players left out of `season`: deleted in it or in an earlier quarter. */
const excludedIn = (season: string, deleted: ReturnType<typeof deletionSeasons>) =>
  new Set(deleted.filter((entry) => entry.season <= season).map((entry) => entry.playerId));

/**
 * Every season with at least one standing, oldest first. Each starts at zero.
 * A quarter whose eligible matches were all played by players deleted in it or
 * earlier has no standings and is left out, as the stored projection has no
 * rows for it (MAR-263). Pass the group's full match history: the engine never pages.
 */
export function computeSeasons(matches: readonly SeasonMatch[], options: SeasonOptions): SeasonTable[] {
  const deleted = deletionSeasons(options);
  const bySeason = new Map<string, SeasonMatch[]>();
  for (const match of sortChronologically(matches)) {
    const key = getSeasonKey(match.date, options.timeZone);
    const list = bySeason.get(key);
    if (list) list.push(match);
    else bySeason.set(key, [match]);
  }
  return [...bySeason]
    .sort(([a], [b]) => compareIds(a, b))
    .map(([season, seasonMatches]) => buildTable(season, seasonMatches, excludedIn(season, deleted)))
    .filter((table) => table.standings.length > 0);
}

/** Standings for one season (e.g. "2026-Q4"); matches from other quarters are ignored. */
export function computeSeasonStandings(
  matches: readonly SeasonMatch[],
  options: SeasonOptions & { season: string },
): SeasonTable {
  const seasonMatches = matches.filter((match) => getSeasonKey(match.date, options.timeZone) === options.season);
  return buildTable(options.season, sortChronologically(seasonMatches), excludedIn(options.season, deletionSeasons(options)));
}

/** The matches that count for a season (e.g. "2026-Q4"): eligible and played in that quarter. */
export function getSeasonMatches<T extends SeasonMatch>(
  matches: readonly T[],
  options: { timeZone: string; season: string },
): T[] {
  return matches.filter(
    (match) => getEligibleMatchResult(match) !== null && getSeasonKey(match.date, options.timeZone) === options.season,
  );
}

/**
 * The «next position» hint for one player (MAR-236 §4.3), from standings in
 * rank order. First rule that applies wins:
 * - leader: alone at rank 1.
 * - tied: shares their rank (exact tie); names the others on it.
 * - tiebreak: the nearest higher rank has the same points; names its players.
 * - gap: points behind the nearest higher rank.
 * Null when the player is not in the table.
 */
export type NextPosition =
  | { kind: "leader" }
  | { kind: "tied"; playerIds: PlayerId[]; rank: number }
  | { kind: "tiebreak"; playerIds: PlayerId[]; rank: number }
  | { kind: "gap"; points: number; rank: number };

export function getNextPosition(standings: readonly SeasonStanding[], playerId: PlayerId): NextPosition | null {
  const own = standings.find((standing) => standing.playerId === playerId);
  if (!own) return null;
  const sameRank = standings.filter((standing) => standing.rank === own.rank && standing.playerId !== playerId);
  if (sameRank.length > 0) return { kind: "tied", playerIds: sameRank.map((s) => s.playerId), rank: own.rank };
  const aboveRank = Math.max(0, ...standings.filter((s) => s.rank < own.rank).map((s) => s.rank));
  if (aboveRank === 0) return { kind: "leader" };
  const above = standings.filter((standing) => standing.rank === aboveRank);
  const points = above[0].points - own.points;
  return points === 0
    ? { kind: "tiebreak", playerIds: above.map((s) => s.playerId), rank: aboveRank }
    : { kind: "gap", points, rank: aboveRank };
}

export interface SeasonStandingRow {
  standing: SeasonStanding;
  /** Shares its rank with a neighbour (an exact tie). */
  shared: boolean;
  /** Level on points with the nearest higher rank: the tie-break decided the order. */
  tiebreak: boolean;
}

/** A standings table (rank order) as display rows, with the tie notes web and native show. */
export function seasonStandingRows(standings: readonly SeasonStanding[]): SeasonStandingRow[] {
  return standings.map((standing, index) => {
    // A shared rank repeats on a neighbour; the last row ranked higher is the nearest higher rank.
    const shared = standings[index - 1]?.rank === standing.rank || standings[index + 1]?.rank === standing.rank;
    const higher = standings.slice(0, index).reverse().find((other) => other.rank < standing.rank);
    return { standing, shared, tiebreak: higher?.points === standing.points };
  });
}

/**
 * getRankMovement for a stored standings table. Players the table leaves out
 * (deleted, MAR-257) are left out of the replay too, so movement matches the
 * ranks shown. `matches` may span other seasons; only `season`'s count.
 */
export function getStandingsMovement(
  matches: readonly SeasonMatch[],
  standings: readonly SeasonStanding[],
  { timeZone, season, startsAt }: { timeZone: string; season: string; startsAt: string | Date },
): Map<PlayerId, number | null> {
  const listed = new Set(standings.map((standing) => standing.playerId));
  const deletedPlayers = new Map(
    getSeasonMatches(matches, { timeZone, season })
      .flatMap((match) => [...match.team1, ...match.team2])
      .filter((playerId) => !listed.has(playerId))
      .map((playerId) => [playerId, startsAt]),
  );
  return getRankMovement(matches, { timeZone, season, deletedPlayers });
}

/**
 * How many places each player moved on the season's last match day (a local
 * calendar day in the group's timezone with at least one eligible match):
 * rank before that day minus rank now, so positive means up. Null for a
 * player whose first match of the season was on that day. Empty for a season
 * without eligible matches.
 */
export function getRankMovement(
  matches: readonly SeasonMatch[],
  options: SeasonOptions & { season: string },
): Map<PlayerId, number | null> {
  const seasonMatches = getSeasonMatches(matches, options);
  const days = seasonMatches.map((match) => getLocalDate(match.date, options.timeZone));
  const lastDay = days.reduce((latest, day) => (day > latest ? day : latest), "");
  const now = computeSeasonStandings(seasonMatches, options);
  const before = new Map(
    computeSeasonStandings(seasonMatches.filter((_, index) => days[index] < lastDay), options)
      .standings.map((standing) => [standing.playerId, standing.rank]),
  );
  return new Map(now.standings.map((standing) => {
    const previous = before.get(standing.playerId);
    return [standing.playerId, previous === undefined ? null : previous - standing.rank];
  }));
}
