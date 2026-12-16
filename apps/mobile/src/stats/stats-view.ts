import { FUN_AWARD_CONFIGS } from "@padelaso/domain/events";
import { getSeasonMatches } from "@padelaso/domain/seasons";
import {
  computeFunAwards,
  filterEventsToMatches,
  getEventLeaderboards,
  getEventRecords,
  getGroupResults,
  getHeadToHeadStats,
  getMvpRankings,
  getPairStats,
} from "@padelaso/domain/stats";
import type { Match, MatchEvent, MatchVote, PlayerId } from "@padelaso/domain/types";

/** A season to count («2026-Q4» in its group's time zone), or null for the whole history. */
export type StatsPeriod = { season: string; timeZone: string } | null;

const plays = (match: Match, playerId: PlayerId) => match.team1.includes(playerId) || match.team2.includes(playerId);

/**
 * Everything the Stats screen shows, from the same `@padelaso/domain`
 * functions and in the same way as the web's Stats page
 * (apps/app/src/app/_components/stats-page-content.tsx), so the same data
 * and filters give the same numbers. With a season, every tab counts only
 * that season's matches, events and votes.
 */
export function buildStatsView({
  playerIds,
  matches,
  events,
  votes,
  selectedPlayer,
  period,
}: {
  playerIds: PlayerId[];
  matches: Match[];
  events: MatchEvent[];
  votes: MatchVote[];
  selectedPlayer: PlayerId | null;
  period: StatsPeriod;
}) {
  const counted = period ? getSeasonMatches(matches, { timeZone: period.timeZone, season: period.season }) : matches;
  const countedEvents = period ? filterEventsToMatches(events, counted) : events;
  const matchIds = period ? new Set(counted.map((match) => match.id)) : null;
  const countedVotes = matchIds ? votes.filter((vote) => matchIds.has(vote.matchId)) : votes;
  const filteredEvents = selectedPlayer ? countedEvents.filter((event) => event.playerId === selectedPlayer) : countedEvents;

  const results = getGroupResults(playerIds, counted);
  const pairs = getPairStats(counted);
  const rivalries = getHeadToHeadStats(counted);

  return {
    /** The matches counted, for the players' recent form. */
    matches: counted,
    matchCount: selectedPlayer ? counted.filter((match) => plays(match, selectedPlayer)).length : counted.length,
    eventCount: selectedPlayer
      ? countedEvents.filter((event) => event.playerId === selectedPlayer).length
      : countedEvents.length,
    /** «Resultados»: each player's record, most matches first. */
    results,
    playerStats: selectedPlayer ? (results.find((stats) => stats.playerId === selectedPlayer) ?? null) : null,
    /** The selected player's matches, newest played first. */
    playerMatches: selectedPlayer
      ? counted
          .filter((match) => plays(match, selectedPlayer))
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      : [],
    mvp: getMvpRankings(countedVotes),
    awards: computeFunAwards(filteredEvents, FUN_AWARD_CONFIGS).filter((award) => award.leaders.length > 0),
    pairs: selectedPlayer
      ? pairs.filter((pair) => pair.player1Id === selectedPlayer || pair.player2Id === selectedPlayer)
      : pairs,
    rivalries: selectedPlayer
      ? rivalries.filter((rivalry) => rivalry.pair1.includes(selectedPlayer) || rivalry.pair2.includes(selectedPlayer))
      : rivalries,
    leaderboards: getEventLeaderboards(filteredEvents, counted),
    eventRecords: getEventRecords(countedEvents, counted),
  };
}

export type StatsView = ReturnType<typeof buildStatsView>;
