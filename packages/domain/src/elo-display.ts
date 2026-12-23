// How Elo reads on screen (MAR-241): match rating changes, the words that
// explain them and rating trends, built from the stored rating history
// (getGroupElo). Copy follows plans/seasons-elo-ux.md §2; no K values or
// formulas reach the normal UI. The wording lives in the shared catalog's
// `elo` namespace: these functions return messages (MAR-318).

import {
  ELO_CALIBRATION_MATCHES,
  ELO_INITIAL_RATING,
  eloK,
  expectedScore,
  ratingHistoriesByPlayer,
  roundRating,
  type EloResult,
  type PlayerRating,
  type PreMatchRating,
  type RatingEvent,
} from "./elo";
import { message, messageKeyOf, type Message, type MessageValue } from "./message";
import { joinNames, seasonShortName } from "./season-copy";
import { DEFAULT_GROUP_TIMEZONE, type GroupSeason } from "./season-lifecycle";
import { SEASON_POINTS, getSeasonKey } from "./seasons";
import type { Match, MatchId, MatchSet, PlayerId } from "./types";

/** Ratings are shown as whole numbers (half away from zero). */
export function shownElo(rating: number): number {
  return roundRating(rating, 0);
}

/** A match's rating change as shown: the difference of the shown ratings, so the three numbers agree. */
export function shownEloChange(event: Pick<RatingEvent, "ratingBefore" | "ratingAfter">): number {
  return shownElo(event.ratingAfter) - shownElo(event.ratingBefore);
}

/**
 * The «Nivel Elo» table (plans/seasons-elo-ux.md §4.10): players who finished
 * calibration ranked by rating, then those still in calibration, unranked.
 * `listed` drops players the table doesn't show (deleted players, MAR-257).
 */
export function eloLeaderboard(
  ratings: readonly PlayerRating[],
  listed: (playerId: string) => boolean,
): { rating: PlayerRating; rank: number | null }[] {
  const shown = ratings.filter((rating) => listed(rating.playerId));
  return [
    ...shown.filter((rating) => !rating.provisional).map((rating, i) => ({ rating, rank: i + 1 })),
    ...shown.filter((rating) => rating.provisional).map((rating) => ({ rating, rank: null })),
  ];
}

/** «+11», «−22» (real minus sign) or «0». */
export function formatEloChange(change: number): string {
  if (change === 0) return "0";
  return change > 0 ? `+${change}` : `−${Math.abs(change)}`;
}

/** «Variación de Elo: más 11», for screen readers. */
export function eloChangeLabel(change: number): Message {
  if (change === 0) return message("elo.changeLabel.none");
  return message(change > 0 ? "elo.changeLabel.up" : "elo.changeLabel.down", { points: Math.abs(change) });
}

/** What a player's shown Elo changes by with each result of the next match. */
export type EloStake = Record<EloResult, number>;

/**
 * The Elo each player plays for (MAR-555): the change the match will show for
 * them once saved with each result, as computeGroupElo works it out. `ratings`
 * are the group's before the match; a player missing there is new.
 */
export function eloStakes(
  ratings: readonly PreMatchRating[],
  team1: readonly PlayerId[],
  team2: readonly PlayerId[],
): Map<PlayerId, EloStake> {
  const table = new Map(ratings.map((rating) => [rating.playerId, rating]));
  const rating = (id: PlayerId) => table.get(id)?.exactRating ?? ELO_INITIAL_RATING;
  const mean = (team: readonly PlayerId[]) => (rating(team[0]) + rating(team[1])) / 2;
  const stakes = new Map<PlayerId, EloStake>();
  for (const [own, opponents] of [[team1, team2], [team2, team1]]) {
    const expected = expectedScore(mean(own), mean(opponents));
    for (const id of own) {
      const before = rating(id);
      const k = eloK(table.get(id)?.matches ?? 0);
      const change = (actual: number) =>
        shownEloChange({ ratingBefore: roundRating(before), ratingAfter: roundRating(before + k * (actual - expected)) });
      stakes.set(id, { win: change(1), draw: change(0.5), loss: change(0) });
    }
  }
  return stakes;
}

/** «Si gana, su Elo sube 11; si pierde, baja 22», for screen readers. */
export const eloStakeLabel = (stake: EloStake) =>
  message("elo.stakes.label", { win: Math.abs(stake.win), loss: Math.abs(stake.loss) });

/** What the stakes are, and what a draw does, under the teams. */
export function eloStakesHint(stakes: ReadonlyMap<PlayerId, EloStake>): Message {
  const even = [...stakes.values()].every((stake) => stake.draw === 0);
  return message("elo.stakes.hint", { draw: message(even ? "elo.stakes.drawEven" : "elo.stakes.drawUneven") });
}

/** «Nivel en calibración · 4/10». */
export const calibrationBadge = (matches: number) =>
  message("elo.calibrationBadge", { matches, total: ELO_CALIBRATION_MATCHES });
export const provisionalChangeNote = (name: string) => message("elo.provisionalChangeNote", { name });

/** Why a team's rating moved as it did, from what was expected before the match. */
export type EloChangeReason =
  | "upset_win"
  | "expected_win"
  | "upset_loss"
  | "expected_loss"
  | "draw_gain"
  | "draw_loss"
  | "even";

/** Why the team moved as it did, in words. */
export function describeEloChange(reason: EloChangeReason): Message {
  return message(`elo.reasons.${messageKeyOf(reason)}`);
}

function reasonFor(result: EloResult, expected: number): EloChangeReason {
  if (expected === 0.5) return "even";
  const favourite = expected > 0.5;
  if (result === "win") return favourite ? "expected_win" : "upset_win";
  if (result === "loss") return favourite ? "upset_loss" : "expected_loss";
  return favourite ? "draw_loss" : "draw_gain";
}

export interface MatchRatingChange {
  playerId: PlayerId;
  team: 1 | 2;
  result: EloResult;
  /** Season points the match gave: 3 win, 2 draw, 1 loss. */
  points: number;
  /** Shown ratings before and after the match. */
  before: number;
  after: number;
  /** after − before, so the three shown numbers always agree. */
  change: number;
  /** In calibration when the match was played. */
  provisional: boolean;
}

export interface MatchRatingSummary {
  changes: MatchRatingChange[];
  teams: { team: 1 | 2; result: EloResult; expected: number; reason: EloChangeReason }[];
  /** A player was calibrating: there is no reliable pre-match forecast. */
  anyProvisional: boolean;
}

/**
 * The rating changes of one match, or null when the match is not in the
 * rating history (unfinished, void or not yet projected).
 */
export function getMatchRatingSummary(events: readonly RatingEvent[], matchId: MatchId): MatchRatingSummary | null {
  const own = events.filter((event) => event.matchId === matchId);
  if (own.length === 0) return null;
  const changes = own.map((event): MatchRatingChange => {
    const before = shownElo(event.ratingBefore);
    const after = shownElo(event.ratingAfter);
    return {
      playerId: event.playerId,
      team: event.team,
      result: event.result,
      points: SEASON_POINTS[event.result],
      before,
      after,
      change: shownEloChange(event),
      provisional: event.provisional,
    };
  });
  const teams = ([1, 2] as const).flatMap((team) => {
    const event = own.find((e) => e.team === team);
    return event ? [{ team, result: event.result, expected: event.expected, reason: reasonFor(event.result, event.expected) }] : [];
  });
  return { changes, teams, anyProvisional: own.some((event) => event.provisional) };
}

export interface EloTrend {
  /** Ratings: the one before the first match in the period, then after each. */
  points: number[];
  matches: number;
  /** «Nivel Elo de Ana: de 1500 a 1530 en 3 partidos (mínimo 1500, máximo 1530)». */
  summary: (name: string) => Message;
}

/**
 * A player's rating over their last `last` matches, over one season (quarter
 * key, in the group's timezone) or over their whole history. Null when they
 * played no rated match in the period.
 */
export function getEloTrend(
  history: readonly RatingEvent[],
  { last, season, timeZone = DEFAULT_GROUP_TIMEZONE }: { last?: number; season?: string; timeZone?: string },
): EloTrend | null {
  let window = season ? history.filter((event) => getSeasonKey(event.playedAt, timeZone) === season) : history;
  if (last !== undefined) window = window.slice(-last);
  if (window.length === 0) return null;
  const points = [window[0].ratingBefore, ...window.map((event) => event.ratingAfter)];
  const count = window.length;
  const period = season
    ? message("elo.trendRange.season", { season: seasonLabel(season) })
    : last !== undefined && count > 1
      ? message("elo.trendRange.last", { count })
      : message("elo.trendRange.matches", { count });
  return {
    points,
    matches: count,
    summary: (name) =>
      message("elo.trendSummary", {
        name,
        from: shownElo(points[0]),
        to: shownElo(points[count]),
        period,
        min: shownElo(Math.min(...points)),
        max: shownElo(Math.max(...points)),
      }),
  };
}

/**
 * Per player, for the «Nivel Elo» table: the last `last` matches' trend points
 * and the last match's shown change. Players without rated matches are absent.
 */
export function recentEloByPlayer(
  events: readonly RatingEvent[],
  last = 10,
): Map<PlayerId, { points: number[]; change: number }> {
  const byPlayer = new Map<PlayerId, { points: number[]; change: number }>();
  for (const [playerId, history] of ratingHistoriesByPlayer(events)) {
    const trend = getEloTrend(history, { last });
    if (trend) byPlayer.set(playerId, { points: trend.points, change: shownEloChange(history[history.length - 1]) });
  }
  return byPlayer;
}

/** The highest rating a player reached after a match, or null without rated matches. */
export function highestElo(history: readonly RatingEvent[]): number | null {
  return history.length === 0 ? null : Math.max(...history.map((event) => event.ratingAfter));
}

export type EloTrendPeriod = "recent" | "season" | "all";

/**
 * The player card's trend periods (plans/seasons-elo-ux.md §4.11): the last 20
 * matches, the current season (only with seasons on) and the whole history.
 */
export function eloTrendPeriods({
  seasonsEnabled,
  season,
  timeZone,
}: {
  seasonsEnabled: boolean;
  /** The current quarter, in the group's timezone. */
  season: string;
  timeZone: string;
}): { value: EloTrendPeriod; label: Message; window: Parameters<typeof getEloTrend>[1] }[] {
  return [
    { value: "recent", label: message("elo.periods.recent", { count: 20 }), window: { last: 20 } },
    ...(seasonsEnabled
      ? [{ value: "season" as const, label: seasonLabel(season), window: { season, timeZone } }]
      : []),
    { value: "all", label: message("elo.periods.all"), window: {} },
  ];
}

/**
 * Where a trend line's points go in a `width` × `height` box: evenly spaced
 * left to right, highest rating at the top, `pad` clear above and below. A flat
 * line sits at the bottom of the padded area.
 */
export function eloTrendCoords(
  points: readonly number[],
  width: number,
  height: number,
  pad = 3,
): { x: number; y: number }[] {
  if (points.length < 2) return [];
  const min = Math.min(...points);
  const span = Math.max(...points) - min || 1;
  return points.map((value, i) => ({
    x: (i / (points.length - 1)) * width,
    y: pad + (1 - (value - min) / span) * (height - pad * 2),
  }));
}

/** «T4 2026» for "2026-Q4". */
export function seasonLabel(season: string): Message {
  const [year, quarter] = season.split("-Q");
  return seasonShortName({ year: Number(year), quarter: Number(quarter) as GroupSeason["quarter"] });
}

/** How the match card explains the rating moves (§4.12). */
export interface MatchRatingView {
  title: Message;
  /** In roster order: team 1's players, then team 2's. */
  changes: MatchRatingChange[];
  explanation:
    | { kind: "provisional"; intro: Message; notes: { playerId: PlayerId; text: Message }[] }
    | { kind: "forecast"; teams: { team: 1 | 2; name: MessageValue; reason: Message }[]; expected: Message };
  footer: Message;
}

/** The match card's heading. */
export const matchRatingTitle = (seasonsEnabled: boolean) =>
  message(seasonsEnabled ? "elo.matchTitle.seasons" : "elo.matchTitle.elo");

/**
 * Under «Partido en juego»: what finishing the match counts for. A match with
 * no set scored yet doesn't count even once finished (getEligibleMatchResult).
 */
export function liveMatchNote(seasonsEnabled: boolean, sets: readonly MatchSet[]): Message {
  const target = message(seasonsEnabled ? "elo.countsFor.seasonAndElo" : "elo.countsFor.elo");
  return sets.some((set) => set.team1Score + set.team2Score > 0)
    ? message("elo.liveNote.scored", { target })
    : message("elo.liveNote.noScore", { target });
}

/**
 * The match detail's «Puntos y nivel Elo» card from a rating summary: rows in
 * roster order and, unless someone was calibrating (no reliable forecast), why
 * each team moved and what was expected before the match.
 */
export function matchRatingView(
  summary: MatchRatingSummary,
  match: Pick<Match, "team1" | "team2">,
  nameOf: (playerId: PlayerId) => string,
  seasonsEnabled: boolean,
): MatchRatingView {
  const roster = [...match.team1, ...match.team2];
  const changes = [...summary.changes].sort((a, b) => roster.indexOf(a.playerId) - roster.indexOf(b.playerId));
  const teamName = (team: 1 | 2) => joinNames((team === 1 ? match.team1 : match.team2).map(nameOf));
  return {
    title: matchRatingTitle(seasonsEnabled),
    changes,
    explanation: summary.anyProvisional
      ? {
          kind: "provisional",
          intro: message("elo.noForecast"),
          // Keyed by player: two players can share a display name.
          notes: changes
            .filter((change) => change.provisional && change.change !== 0)
            .map((change) => ({ playerId: change.playerId, text: provisionalChangeNote(nameOf(change.playerId)) })),
        }
      : {
          kind: "forecast",
          teams: summary.teams.map(({ team, reason }) => ({ team, name: teamName(team), reason: describeEloChange(reason) })),
          expected: message("elo.expectedResult", {
            teams: summary.teams
              .map(({ team, expected }): MessageValue =>
                message("elo.expectedTeam", { team: teamName(team), percent: Math.round(expected * 100) }))
              .reduce((first, second) => message("elo.expectedTeams", { first, second })),
            note: message("elo.expected"),
          }),
        },
    footer: message(seasonsEnabled ? "elo.footer.seasons" : "elo.footer.elo"),
  };
}
