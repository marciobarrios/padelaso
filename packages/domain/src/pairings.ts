// Balanced pair suggestion (MAR-243). For four players there are three ways
// to split them into two pairs; each is scored from the group's current Elo
// (team rating = mean of the two players, as in the Elo replay) and the most
// even one is suggested. It is advice only: nothing here changes a rating.

import { ELO_CALIBRATION_MATCHES, ELO_INITIAL_RATING, expectedScore, roundRating, type PlayerRating } from "./elo";
import { compareIds } from "./matches";
import type { PlayerId } from "./types";

export interface PairingPlayer {
  playerId: PlayerId;
  /** Current Elo, or the starting level for a player with no eligible match. */
  rating: number;
  matches: number;
  /** Still calibrating (fewer than 10 eligible matches), so the estimate is rough. */
  provisional: boolean;
  /** No eligible match yet: rated at the starting level. */
  unrated: boolean;
}

export interface PairingOption {
  team1: [PlayerId, PlayerId];
  team2: [PlayerId, PlayerId];
  /** Mean Elo of each pair (1 decimal). */
  team1Rating: number;
  team2Rating: number;
  /** Chance each pair wins, before play (4 decimals; a draw counts half). */
  team1WinProbability: number;
  team2WinProbability: number;
  /** Difference between the two pair ratings (1 decimal); 0 is perfectly even. */
  gap: number;
}

export interface PairingSuggestion {
  /** The four players, by id. */
  players: PairingPlayer[];
  /** All three pairings, most balanced first. */
  options: PairingOption[];
  /** The most balanced pairing: options[0]. */
  suggested: PairingOption;
  /** True when any player is new or calibrating. */
  uncertain: boolean;
}

/** Mean Elo of a pair, as in the Elo replay. */
function pairRating(players: readonly PairingPlayer[], team: readonly PlayerId[]): number {
  const rating = (id: PlayerId) => players.find((player) => player.playerId === id)?.rating ?? ELO_INITIAL_RATING;
  return (rating(team[0]) + rating(team[1])) / 2;
}

/**
 * Chance that `team1` beats `team2` (4 decimals), for any split of a
 * suggestion's players: the suggested one or the one the friends chose.
 */
export function pairWinProbability(players: readonly PairingPlayer[], team1: readonly PlayerId[], team2: readonly PlayerId[]): number {
  return roundRating(expectedScore(pairRating(players, team1), pairRating(players, team2)), 4);
}

/**
 * Scores the three pairings of `playerIds` from `ratings` (the group's Elo
 * table, e.g. ratingsBefore(events, matchDate)). Players are put in id order
 * first, so the result never depends on selection order: team 1 always holds
 * the lowest id, and pairings with the same gap keep the order
 * ab|cd, ac|bd, ad|bc.
 */
export function suggestPairings(playerIds: readonly PlayerId[], ratings: readonly PlayerRating[]): PairingSuggestion {
  const ids = [...new Set(playerIds)].sort(compareIds);
  if (ids.length !== 4 || playerIds.length !== 4) throw new Error("A pairing needs four different players");

  const table = new Map(ratings.map((rating) => [rating.playerId, rating]));
  const players = ids.map((playerId): PairingPlayer => {
    const known = table.get(playerId);
    const matches = known?.matches ?? 0;
    return {
      playerId,
      rating: known?.rating ?? ELO_INITIAL_RATING,
      matches,
      provisional: matches < ELO_CALIBRATION_MATCHES,
      unrated: !known,
    };
  });

  const [a, b, c, d] = ids;
  const splits: [[PlayerId, PlayerId], [PlayerId, PlayerId]][] = [
    [[a, b], [c, d]],
    [[a, c], [b, d]],
    [[a, d], [b, c]],
  ];
  const options = splits
    .map(([team1, team2]) => {
      const team1Rating = pairRating(players, team1);
      const team2Rating = pairRating(players, team2);
      const team1WinProbability = pairWinProbability(players, team1, team2);
      const option: PairingOption = {
        team1,
        team2,
        team1Rating: roundRating(team1Rating),
        team2Rating: roundRating(team2Rating),
        team1WinProbability,
        team2WinProbability: roundRating(1 - team1WinProbability, 4),
        gap: roundRating(Math.abs(team1Rating - team2Rating)),
      };
      return { option, gap: Math.abs(team1Rating - team2Rating) };
    })
    // Stable sort: equal gaps keep the split order above.
    .sort((x, y) => x.gap - y.gap)
    .map(({ option }) => option);

  return { players, options, suggested: options[0], uncertain: players.some((player) => player.provisional) };
}
