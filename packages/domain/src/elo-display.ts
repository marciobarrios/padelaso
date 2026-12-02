// How Elo reads on screen (MAR-241): match rating changes, the words that
// explain them and rating trends, built from the stored rating history
// (getGroupElo). Copy follows plans/seasons-elo-ux.md §2; no K values or
// formulas reach the normal UI.

import { ELO_CALIBRATION_MATCHES, roundRating, type EloResult, type PlayerRating, type RatingEvent } from "./elo";
import { DEFAULT_GROUP_TIMEZONE } from "./season-lifecycle";
import { SEASON_POINTS, getSeasonKey } from "./seasons";
import type { MatchId, PlayerId } from "./types";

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

export function eloChangeLabel(change: number): string {
  if (change === 0) return "Variación de Elo: sin cambios";
  return `Variación de Elo: ${change > 0 ? "más" : "menos"} ${Math.abs(change)}`;
}

export const ELO_COPY = {
  explainer:
    "El nivel Elo estima cómo juegas. Sube si ganas y baja si pierdes, y se mueve más cuando el resultado sorprende: ganar a una pareja más fuerte suma más que ganar a una más débil. No se reinicia entre temporadas.",
  calibration:
    "Durante tus primeros diez partidos, tu nivel Elo se ajusta más rápidamente para encontrar tu nivel de juego.",
  factorHelp:
    "El factor de ajuste decide cuánto se mueve tu nivel en cada partido. Es mayor durante la calibración y luego se estabiliza.",
  pointsExplainer:
    "Cada partido terminado de dos contra dos suma: 3 puntos por victoria, 2 por empate y 1 por derrota. Los partidos sin terminar, anulados o con jugadores incompletos no cuentan. No hay límite: cuantos más partidos juegas, más puntos sumas. Cada temporada empieza de cero.",
  compare:
    "Los puntos de temporada premian jugar y ganar este trimestre. El nivel Elo estima tu nivel de juego a largo plazo. El índice resume tu rendimiento histórico.",
  expected:
    "El resultado esperado cuenta el empate como medio partido ganado, así que no es exactamente la probabilidad de ganar.",
  noForecast:
    "Hay jugadores en calibración: todavía no hay datos suficientes para un pronóstico fiable.",
  notCounted: "Este partido no cuenta para la temporada ni para el nivel Elo.",
  noRatedMatches: "Aún no hay partidos terminados que cuenten para el nivel Elo.",
} as const;

export const calibrationBadge = (matches: number) => `Nivel en calibración · ${matches}/${ELO_CALIBRATION_MATCHES}`;
export const provisionalChangeNote = (name: string) => `Variación mayor: ${name} está en calibración.`;

/** Why a team's rating moved as it did, from what was expected before the match. */
export type EloChangeReason =
  | "upset_win"
  | "expected_win"
  | "upset_loss"
  | "expected_loss"
  | "draw_gain"
  | "draw_loss"
  | "even";

const REASONS: Record<EloChangeReason, string> = {
  upset_win: "Ganaron a una pareja con más nivel Elo, así que suben más.",
  expected_win: "Eran favoritos, así que ganar suma menos.",
  upset_loss: "Eran favoritos, así que perder resta más.",
  expected_loss: "Perdieron contra una pareja con más nivel Elo, así que restan menos.",
  draw_gain: "Empataron contra una pareja con más nivel Elo, así que suben.",
  draw_loss: "Eran favoritos y empataron, así que bajan.",
  even: "Las parejas tenían el mismo nivel Elo.",
};

export function describeEloChange(reason: EloChangeReason): string {
  return REASONS[reason];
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
  summary: (name: string) => string;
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
    ? `en la temporada ${seasonLabel(season)}`
    : last !== undefined && count > 1
      ? `en los últimos ${count} partidos`
      : `en ${count} ${count === 1 ? "partido" : "partidos"}`;
  return {
    points,
    matches: count,
    summary: (name) =>
      `Nivel Elo de ${name}: de ${shownElo(points[0])} a ${shownElo(points[count])} ${period}` +
      ` (mínimo ${shownElo(Math.min(...points))}, máximo ${shownElo(Math.max(...points))})`,
  };
}

/** «T4 2026» for "2026-Q4". */
export function seasonLabel(season: string): string {
  const [year, quarter] = season.split("-Q");
  return `T${quarter} ${year}`;
}
