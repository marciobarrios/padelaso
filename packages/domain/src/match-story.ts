// The short story of a match (MAR-557): sentences picked from what was recorded
// of it, never from anything else. Returns messages; the wording lives in the
// shared catalog's `matches.story` namespace.

import type { MatchRatingSummary } from "./elo-display";
import { getEventConfig, matchHighlights, voteWinners, type MatchHighlight } from "./events";
import { getMatchTeamLabel, getMatchTeamSlots, getSetWins, type TeamSlotPlayer } from "./matches";
import { message, type Message, type MessageValue } from "./message";
import { joinNames } from "./season-copy";
import { getMatchCombos } from "./stats";
import type { Match, MatchEventType, PlayerId } from "./types";

/** At or above this chance (in %), winning isn't told as an upset. */
const UPSET_BELOW = 45;

export interface MatchStoryInput {
  match: Pick<Match, "team1" | "team2" | "sets" | "finishedAt">;
  events: readonly { type: MatchEventType; playerId: PlayerId; createdAt: string | Date }[];
  votes: readonly { voteType: string; votedForPlayerId: PlayerId }[];
  /** The match's rating changes, or null when it isn't rated or they aren't known yet. */
  rating: MatchRatingSummary | null;
  /** The group's players. A match player missing here was deleted: only the result mentions them. */
  players: ReadonlyMap<PlayerId, TeamSlotPlayer>;
  /** `common.deletedPlayer`. */
  deletedLabel: string;
}

/**
 * Up to five sentences: the result, one or two moments, a combo, the MVP and
 * the Elo. With no moments and no MVP it's the result alone, and with no
 * result (live, or no set with a score) there is no story.
 */
export function matchStory({ match, events, votes, rating, players, deletedLabel }: MatchStoryInput): Message[] {
  const sets = match.sets.filter((set) => set.team1Score + set.team2Score > 0);
  if (match.finishedAt === null || sets.length === 0) return [];

  // Only the match's own players: an edited match can keep votes for someone no longer in it.
  const named = new Set([...match.team1, ...match.team2].filter((id) => players.has(id)));
  const nameOf = (id: PlayerId) => players.get(id)!.name;
  const { team1Wins, team2Wins } = getSetWins(sets);
  const winner = team1Wins === team2Wins ? null : team1Wins > team2Wins ? 1 : 2;

  const pair = (team: readonly PlayerId[]) =>
    joinNames(getMatchTeamSlots(team, players).map((slot) => getMatchTeamLabel([slot], deletedLabel)));
  const story = [resultSentence()];

  const own = events.filter((event) => named.has(event.playerId));
  const highlights = matchHighlights(own, Infinity);
  const isMiss = ({ type }: MatchHighlight) => getEventConfig(type).sentiment === "negative";
  const shine = highlights.find((highlight) => !isMiss(highlight));
  const miss = highlights.find(isMiss);
  const combo = getMatchCombos(own)[0];
  const mvps = voteWinners(votes, "mvp");
  const mvpKnown = mvps.length > 0 && mvps.every((id) => named.has(id));
  if (highlights.length === 0 && !mvpKnown) return story;

  if (shine) story.push(momentSentence(shine));
  // A combo takes the miss's place, so the story stays within five sentences.
  if (miss && !(shine && combo)) story.push(momentSentence(miss));
  if (combo) story.push(message("matches.story.combo", { name: nameOf(combo.playerId), combo: combo.award.title }));
  if (mvpKnown) story.push(mvpSentence());
  const elo = eloSentence();
  if (elo) story.push(elo);
  return story;

  function resultSentence(): Message {
    // The winners' games first, whichever team they are.
    const score = sets
      .map(({ team1Score, team2Score }) => (winner === 2 ? `${team2Score}-${team1Score}` : `${team1Score}-${team2Score}`))
      .join(", ");
    if (winner === null) {
      return message("matches.story.draw", { team1: pair(match.team1), team2: pair(match.team2), score });
    }
    const values = {
      winners: pair(winner === 1 ? match.team1 : match.team2),
      losers: pair(winner === 1 ? match.team2 : match.team1),
      score,
    };
    const lost = (set: (typeof sets)[number]) =>
      winner === 1 ? set.team1Score < set.team2Score : set.team2Score < set.team1Score;
    const before = getSetWins(sets.slice(0, -1));
    if (lost(sets[0])) return message("matches.story.comeback", values);
    if (sets.length > 1 && before.team1Wins === before.team2Wins) return message("matches.story.decider", values);
    if (sets.length > 1 && !sets.some(lost)) return message("matches.story.sweep", values);
    return message("matches.story.win", values);
  }

  function momentSentence({ type, playerId, count }: MatchHighlight): Message {
    const { label, sentiment } = getEventConfig(type);
    const event: MessageValue = count > 1 ? message("matches.story.times", { event: label, count }) : label;
    return message(`matches.story.moment.${sentiment}`, { name: nameOf(playerId), event });
  }

  function mvpSentence(): Message {
    if (mvps.length > 1) return message("matches.story.mvpShared", { names: joinNames(mvps.map(nameOf)) });
    const cast = votes.filter((vote) => vote.voteType === "mvp");
    const [id] = mvps;
    const lost = winner !== null && (winner === 1 ? match.team2 : match.team1).includes(id);
    return message(lost ? "matches.story.mvpLost" : "matches.story.mvp", {
      name: nameOf(id),
      votes: cast.filter((vote) => vote.votedForPlayerId === id).length,
      total: cast.length,
    });
  }

  function eloSentence(): Message | null {
    if (!rating) return null;
    // Right after an edit, until the ratings are read again, they can be about other players or another result.
    const current =
      rating.changes.every(({ playerId, team }) => (team === 1 ? match.team1 : match.team2).includes(playerId)) &&
      rating.teams.every(({ team, result }) => result === (winner === null ? "draw" : team === winner ? "win" : "loss"));
    if (!current) return null;
    const upset = rating.teams.find(({ team, reason }) => team === winner && reason === "upset_win");
    const percent = upset && Math.round(upset.expected * 100);
    // While someone calibrates there's no reliable forecast.
    if (percent !== undefined && percent < UPSET_BELOW && !rating.anyProvisional) {
      return message("matches.story.upset", { team: pair(winner === 1 ? match.team1 : match.team2), percent });
    }
    const points = Math.max(...rating.changes.map(({ change }) => change));
    const top = rating.changes.filter(({ playerId, change }) => change === points && named.has(playerId));
    if (points <= 0 || top.length === 0) return null;
    return message("matches.story.elo", { points, names: joinNames(top.map(({ playerId }) => nameOf(playerId))) });
  }
}
