// Read-only replay for MAR-232: quarterly seasons, 3/2/1 points and doubles
// Elo. This is a spike, not the production engine (MAR-234, MAR-235). It is
// not exported from the package; scripts/season-backtest.ts drives it and
// plans/seasons-elo-awards.md records the results and the rules it assumes.

// It imports only types so Node can run it without a build step; MAR-234
// should reuse getSetWins and validateMatchTeams from ./matches instead of
// the equivalent checks below.
import type { MatchSet } from "./types";

export interface ReplayMatch {
  id: string;
  /** ISO instant the match was played. */
  date: string;
  /** Recording order for matches with the same date. */
  createdAt?: string;
  team1: [string, string];
  team2: [string, string];
  sets: MatchSet[];
  /** False for a match known to be unfinished or void; it scores nothing. */
  finished?: boolean;
}

/** Parses "6-4 3-6 7-5" into sets, team 1's games first. */
export function parseScore(score: string): MatchSet[] {
  return score.split(" ").map((set) => {
    const [team1Score, team2Score] = set.split("-").map(Number);
    return { team1Score, team2Score };
  });
}

export type Outcome = "team1" | "team2" | "draw";

/** Season points for a win, a draw and a loss (confirmed 2026-11-30). */
export const SEASON_POINTS = { win: 3, draw: 2, loss: 1 } as const;
export const ELO_START = 1500;
export const ELO_K = 32;
export const BEST_WEEKS = 8;
export const MEAN_MIN_MATCHES = 15;

/**
 * More sets won wins. Equal sets won (one tied set such as 8-8, or 1-1 in
 * sets) is a draw. Games do not break a set tie. A match with no valid set
 * (none recorded, or every set 0-0) is void and scores nothing.
 */
export function matchOutcome(match: Pick<ReplayMatch, "sets">): Outcome | null {
  if (!match.sets.some((set) => set.team1Score + set.team2Score > 0)) return null;
  let team1Wins = 0;
  let team2Wins = 0;
  for (const set of match.sets) {
    if (set.team1Score > set.team2Score) team1Wins++;
    else if (set.team2Score > set.team1Score) team2Wins++;
  }
  if (team1Wins === team2Wins) return "draw";
  return team1Wins > team2Wins ? "team1" : "team2";
}

/**
 * Eligible for season points and Elo: four distinct players and a result.
 * Before MAR-257, deleting a player removed them from past matches, leaving a
 * team of one; those matches drop out of seasons and Elo. Deletion now keeps
 * the matches 2v2 with an anonymous placeholder.
 */
export function matchResult(match: ReplayMatch): Outcome | null {
  if (match.finished === false) return null;
  const players = [...match.team1, ...match.team2];
  if (match.team1.length !== 2 || match.team2.length !== 2 || new Set(players).size !== 4) return null;
  return matchOutcome(match);
}

/** Deterministic chronology: date, then recording time, then id. */
export function sortChronologically<T extends ReplayMatch>(matches: T[]): T[] {
  return [...matches].sort(
    (a, b) =>
      Date.parse(a.date) - Date.parse(b.date) ||
      Date.parse(a.createdAt ?? a.date) - Date.parse(b.createdAt ?? b.date) ||
      a.id.localeCompare(b.id),
  );
}

/** Calendar date (YYYY-MM-DD) of an instant in the group's timezone. */
export function localDate(iso: string, timeZone: string): string {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(iso));
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function append<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Calendar quarter in the group's timezone, e.g. "2026-Q4". */
export function seasonKey(iso: string, timeZone: string): string {
  const [year, month] = localDate(iso, timeZone).split("-").map(Number);
  return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
}

/**
 * The Monday (YYYY-MM-DD) that starts the match's week, in the group's
 * timezone. A week that crosses a quarter boundary counts as two rounds, one
 * in each season, because rounds are grouped by season first.
 */
export function weekKey(iso: string, timeZone: string): string {
  const day = new Date(`${localDate(iso, timeZone)}T00:00:00Z`);
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day.toISOString().slice(0, 10);
}

interface PlayerResult {
  playerId: string;
  outcome: "win" | "draw" | "loss";
  points: number;
  gamesFor: number;
  gamesAgainst: number;
  week: string;
}

function playerResults(match: ReplayMatch, timeZone: string): PlayerResult[] {
  const outcome = matchResult(match);
  if (!outcome) return [];
  const games1 = match.sets.reduce((sum, set) => sum + set.team1Score, 0);
  const games2 = match.sets.reduce((sum, set) => sum + set.team2Score, 0);
  const week = weekKey(match.date, timeZone);
  const result = (playerId: string, team: 1 | 2): PlayerResult => {
    const kind = outcome === "draw" ? "draw" : outcome === `team${team}` ? "win" : "loss";
    return {
      playerId,
      outcome: kind,
      points: SEASON_POINTS[kind],
      gamesFor: team === 1 ? games1 : games2,
      gamesAgainst: team === 1 ? games2 : games1,
      week,
    };
  };
  return [
    ...match.team1.map((id) => result(id, 1)),
    ...match.team2.map((id) => result(id, 2)),
  ];
}

export type RankingMethod = "uncapped" | "bestWeeks" | "mean";

export interface StandingRow {
  playerId: string;
  /** 1-based; players with an exact tie share a rank ("1224" style). */
  rank: number | null;
  matches: number;
  weeks: number;
  wins: number;
  draws: number;
  losses: number;
  /** Uncapped season points. */
  points: number;
  /** The value the method ranks by (points, best-week sum or mean). */
  score: number;
  gameDifference: number;
  /** Game difference per match, shown for comparison across formats. */
  gameDifferencePerMatch: number;
  /** False when the method excludes the player (mean below the minimum). */
  qualified: boolean;
}

/**
 * Season standings for one method. Tie-break order (confirmed): score, wins,
 * then total game difference; a remaining exact tie shares the rank.
 *
 * - uncapped: sum of 3/2/1 points over every eligible match.
 * - bestWeeks: each week's round score is the player's mean points per match
 *   that week (1 to 3); the season score is the sum of their best 8 rounds.
 *   Missing weeks count as nothing, so 8 attended weeks are needed to max out.
 * - mean: mean points per match; ranked only with at least 15 matches, the
 *   rest are listed unranked.
 */
export function seasonStandings(
  matches: ReplayMatch[],
  method: RankingMethod,
  timeZone: string,
  options: { meanMinMatches?: number } = {},
): StandingRow[] {
  const meanMin = options.meanMinMatches ?? MEAN_MIN_MATCHES;
  const byPlayer = new Map<string, PlayerResult[]>();
  for (const match of matches) {
    for (const result of playerResults(match, timeZone)) append(byPlayer, result.playerId, result);
  }

  const rows: StandingRow[] = [...byPlayer].map(([playerId, results]) => {
    const points = results.reduce((sum, r) => sum + r.points, 0);
    const gameDifference = results.reduce((sum, r) => sum + r.gamesFor - r.gamesAgainst, 0);
    const weekly = new Map<string, number[]>();
    for (const r of results) append(weekly, r.week, r.points);
    const roundScores = [...weekly.values()]
      .map((list) => list.reduce((a, b) => a + b, 0) / list.length)
      .sort((a, b) => b - a);
    const score =
      method === "uncapped"
        ? points
        : method === "bestWeeks"
          ? roundScores.slice(0, BEST_WEEKS).reduce((a, b) => a + b, 0)
          : points / results.length;
    return {
      playerId,
      rank: null,
      matches: results.length,
      weeks: weekly.size,
      wins: results.filter((r) => r.outcome === "win").length,
      draws: results.filter((r) => r.outcome === "draw").length,
      losses: results.filter((r) => r.outcome === "loss").length,
      points,
      score: round(score, 4),
      gameDifference,
      gameDifferencePerMatch: round(gameDifference / results.length, 4),
      qualified: method !== "mean" || results.length >= meanMin,
    };
  });

  const compare = (a: StandingRow, b: StandingRow) =>
    Number(b.qualified) - Number(a.qualified) ||
    b.score - a.score ||
    b.wins - a.wins ||
    b.gameDifference - a.gameDifference;
  rows.sort((a, b) => compare(a, b) || a.playerId.localeCompare(b.playerId));
  rows.forEach((row, index) => {
    if (!row.qualified) return;
    const previous = rows[index - 1];
    row.rank = previous && previous.qualified && compare(previous, row) === 0 ? previous.rank : index + 1;
  });
  return rows;
}

export function groupBySeason<T extends ReplayMatch>(matches: T[], timeZone: string): Map<string, T[]> {
  const seasons = new Map<string, T[]>();
  for (const match of sortChronologically(matches)) {
    append(seasons, seasonKey(match.date, timeZone), match);
  }
  return seasons;
}

// ---------- Elo ----------

/** Chance that a team rated `team` beats one rated `opponents`. */
export function expectedScore(team: number, opponents: number): number {
  return 1 / (1 + 10 ** ((opponents - team) / 400));
}

export interface EloOptions {
  k?: number;
  /** Matches with a higher K while a player is new; 0 disables it. */
  provisionalMatches?: number;
  provisionalK?: number;
}

export interface EloPrediction {
  matchId: string;
  /** Chance team 1 wins, before the match. */
  expected: number;
  /** 1 win, 0.5 draw, 0 loss for team 1. */
  actual: number;
  /** Fewest prior matches among the four players. */
  minExperience: number;
}

export interface EloReplay {
  ratings: Map<string, number>;
  matchesPlayed: Map<string, number>;
  predictions: EloPrediction[];
  /** Rating after each of a player's matches, in order. */
  history: Map<string, number[]>;
}

/**
 * Group-scoped doubles Elo. Each team's rating is the mean of its two players;
 * expected = 1 / (1 + 10^((opp - team) / 400)); every player on a team moves by
 * K x (actual - expected), so a match is zero-sum when all four share a K.
 * Draws score 0.5; margin is ignored. No decay, no seasonal reset.
 */
export function replayElo(matches: ReplayMatch[], options: EloOptions = {}): EloReplay {
  const k = options.k ?? ELO_K;
  const start = ELO_START;
  const provisionalMatches = options.provisionalMatches ?? 0;
  const provisionalK = options.provisionalK ?? k;
  const ratings = new Map<string, number>();
  const matchesPlayed = new Map<string, number>();
  const history = new Map<string, number[]>();
  const predictions: EloPrediction[] = [];
  const rating = (id: string) => ratings.get(id) ?? start;

  for (const match of sortChronologically(matches)) {
    const outcome = matchResult(match);
    if (!outcome) continue;
    const team1 = (rating(match.team1[0]) + rating(match.team1[1])) / 2;
    const team2 = (rating(match.team2[0]) + rating(match.team2[1])) / 2;
    const expected = expectedScore(team1, team2);
    const actual = outcome === "team1" ? 1 : outcome === "team2" ? 0 : 0.5;
    const players = [...match.team1, ...match.team2];
    predictions.push({
      matchId: match.id,
      expected,
      actual,
      minExperience: Math.min(...players.map((id) => matchesPlayed.get(id) ?? 0)),
    });
    for (const id of players) {
      const played = matchesPlayed.get(id) ?? 0;
      const playerK = played < provisionalMatches ? provisionalK : k;
      const onTeam1 = match.team1.includes(id);
      const updated = rating(id) + (onTeam1 ? 1 : -1) * playerK * (actual - expected);
      ratings.set(id, updated);
      matchesPlayed.set(id, played + 1);
      append(history, id, updated);
    }
  }
  return { ratings, matchesPlayed, predictions, history };
}

export interface Calibration {
  n: number;
  brier: number;
  logLoss: number;
  /** Share of decided matches where the favourite won. */
  accuracy: number;
}

/** Brier score and log loss of pre-match predictions (lower is better). */
export function calibration(predictions: EloPrediction[]): Calibration {
  const n = predictions.length;
  if (n === 0) return { n, brier: 0, logLoss: 0, accuracy: 0 };
  const clamp = (p: number) => Math.min(1 - 1e-9, Math.max(1e-9, p));
  const brier = predictions.reduce((s, p) => s + (p.expected - p.actual) ** 2, 0) / n;
  const logLoss =
    predictions.reduce(
      (s, p) => s - (p.actual * Math.log(clamp(p.expected)) + (1 - p.actual) * Math.log(1 - clamp(p.expected))),
      0,
    ) / n;
  const decided = predictions.filter((p) => p.actual !== 0.5 && p.expected !== 0.5);
  const hits = decided.filter((p) => (p.expected > 0.5) === (p.actual === 1)).length;
  return {
    n,
    brier: round(brier, 4),
    logLoss: round(logLoss, 4),
    accuracy: decided.length ? round(hits / decided.length, 4) : 0,
  };
}

// ---------- Comparison helpers ----------

/** Spearman rank correlation of two equal-length numeric series. */
export function spearman(xs: number[], ys: number[]): number {
  if (xs.length < 2) return 0;
  const ranks = (values: number[]) => {
    const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const result = new Array<number>(values.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
      for (let m = i; m <= j; m++) result[order[m][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return result;
  };
  const rx = ranks(xs);
  const ry = ranks(ys);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return dx && dy ? round(num / Math.sqrt(dx * dy), 3) : 0;
}

export function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
