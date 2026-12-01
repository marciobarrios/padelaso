import { describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { getGroupElo, getGroupSeasonAwards, getGroupSeasonStandings, getMemberGroup, listAllGroupMatches, listGroupMatchesPage, listGroupPlayers, listMatches } from '../src/queries';

const GROUP = '33333333-3333-4333-8333-333333333333';
const PLAYER = '44444444-4444-4444-8444-444444444444';
const row = (i: number) => ({ id: `m${i}`, date: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z',
  group_id: GROUP, team1: [PLAYER], team2: ['p2'], sets: [{ team1Score: 6, team2Score: 4 }] });

/** A PostgREST stub that caps every response at `maxRows`, like the API's max_rows setting. */
function capped(total: number, maxRows: number, makeRow: (i: number) => object = row) {
  const requests: URL[] = [];
  const client = createClient('https://example.supabase.co', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      const from = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? total);
      const end = Math.min(from + limit - 1, from + maxRows - 1, total - 1);
      const rows = Array.from({ length: Math.max(0, end - from + 1) }, (_, i) => makeRow(from + i));
      return Response.json(rows, { headers: { 'Content-Range': `${from}-${end}/${total}` } });
    } },
  });
  return { client, requests };
}

describe('web match list', () => {
  it('reads every match of a group when it has more than one page', async () => {
    const { client, requests } = capped(1001, 1000);
    const matches = await listMatches(client, GROUP);
    expect(matches.map((m) => m.id)).toEqual(Array.from({ length: 1001 }, (_, i) => `m${i}`));
    expect(requests).toHaveLength(2);
    // Newest recorded first, as the home and matches pages show it; id keeps pages stable.
    expect(requests.every((url) => url.searchParams.get('order') === 'created_at.desc,id.desc')).toBe(true);
  });
});

describe('MCP read queries', () => {
  it('reads every match even when the API caps rows per response', async () => {
    const { client, requests } = capped(2350, 500);
    const matches = await listAllGroupMatches(client, GROUP);
    expect(matches).toHaveLength(2350);
    expect(new Set(matches.map((m) => m.id)).size).toBe(2350);
    expect(requests).toHaveLength(5);
  });

  it('pages with one look-ahead row', async () => {
    const { client } = capped(12, 1000);
    expect(await listGroupMatchesPage(client, GROUP, { limit: 10, offset: 0 }))
      .toMatchObject({ hasMore: true, matches: { length: 10 } });
    expect(await listGroupMatchesPage(client, GROUP, { limit: 10, offset: 10 }))
      .toMatchObject({ hasMore: false, matches: { length: 2 } });
  });

  it('refuses IDs that could alter the PostgREST filter', async () => {
    const { client, requests } = capped(1, 10);
    await expect(listAllGroupMatches(client, GROUP, { playerId: `${PLAYER}},id.neq.{x` })).rejects.toThrow();
    await expect(getMemberGroup(client, 'not-a-uuid')).rejects.toThrow();
    await expect(listGroupPlayers(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe('getGroupElo', () => {
  /** Stored rating rows: match i has sequence i, team 1 (a, b) beats team 2 (c, d). */
  const ratingRow = (i: number) => {
    const match = Math.floor(i / 4);
    const slot = i % 4;
    const team = slot < 2 ? 1 : 2;
    const before = 1500 + (team === 1 ? match : -match) * 16.04;
    return {
      match_id: `m${String(match).padStart(5, '0')}`, player_id: ['a', 'b', 'c', 'd'][slot], sequence: match, team,
      result: team === 1 ? 'win' : 'loss', actual: team === 1 ? 1 : 0,
      played_at: `2026-01-01T10:00:00.123456+00:00`,
      team_rating: before, opponent_rating: 1500, expected: 0.5000049, k: match < 10 ? 64 : 32,
      provisional: match < 10, match_number: match + 1,
      rating_before: before, rating_after: before + (team === 1 ? 16.04 : -16.04),
    };
  };

  it('reads every stored rating event across capped pages, in replay order, scoped to the group', async () => {
    const { client, requests } = capped(1500 * 4, 1000, ratingRow);
    const elo = await getGroupElo(client, GROUP);
    expect(requests).toHaveLength(6);
    expect(requests.every((url) => url.pathname.endsWith('/group_rating_events'))).toBe(true);
    expect(requests.every((url) => url.searchParams.get('group_id') === `eq.${GROUP}`)).toBe(true);
    expect(requests.every((url) => url.searchParams.get('order') === 'sequence.asc,team.asc,player_id.asc')).toBe(true);
    expect(elo.groupId).toBe(GROUP);
    expect(new Set(elo.events.map((e) => e.matchId)).size).toBe(1500);
    expect(elo.ratings.map((r) => [r.playerId, r.matches, r.provisional, r.lastMatchId]))
      .toEqual([['a', 1500, false, 'm01499'], ['b', 1500, false, 'm01499'], ['c', 1500, false, 'm01499'], ['d', 1500, false, 'm01499']]);
  });

  it('rounds like the replay engine and drops the microseconds Postgres sends', async () => {
    const { client } = capped(4, 10, ratingRow);
    const elo = await getGroupElo(client, GROUP);
    expect(elo.events[0]).toEqual({
      matchId: 'm00000', playerId: 'a', playedAt: '2026-01-01T10:00:00.123Z', sequence: 0, team: 1, result: 'win',
      actual: 1, teamRating: 1500, opponentRating: 1500, expected: 0.5, k: 64, provisional: true, matchNumber: 1,
      ratingBefore: 1500, ratingAfter: 1516, delta: 16,
    });
    // The table takes the latest full-precision rating, highest first.
    expect(elo.ratings.map((r) => [r.playerId, r.rating])).toEqual([['a', 1516], ['b', 1516], ['c', 1484], ['d', 1484]]);
  });

  it('is empty for a group the caller cannot read', async () => {
    const { client } = capped(0, 10, ratingRow);
    expect(await getGroupElo(client, GROUP)).toEqual({ groupId: GROUP, ratings: [], events: [] });
  });

  it('rejects a malformed group id before any request', async () => {
    const { client, requests } = capped(1, 10, ratingRow);
    await expect(getGroupElo(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe('getGroupSeasonStandings', () => {
  const standing = (year: number, quarter: number, player: string, rank: number, wins: number, losses: number,
    gamesFor: number, gamesAgainst: number) => ({
    year, quarter, player_id: player, rank, matches: wins + losses, wins, draws: 0, losses,
    points: wins * 3 + losses, games_for: gamesFor, games_against: gamesAgainst,
  });
  const rows = [
    standing(2026, 3, 'a', 1, 6, 0, 36, 10),
    standing(2026, 3, 'b', 1, 6, 0, 36, 10),
    standing(2026, 3, 'c', 3, 0, 6, 10, 36),
    standing(2026, 4, 'c', 1, 2, 0, 12, 5),
    standing(2026, 4, 'a', 2, 0, 2, 5, 12),
  ];

  it('groups the stored rows into season tables with the engine\'s display fields', async () => {
    const { client, requests } = capped(rows.length, 1000, (i) => rows[i]);
    const tables = await getGroupSeasonStandings(client, GROUP);
    expect(requests[0].pathname.endsWith('/group_season_standings')).toBe(true);
    expect(requests[0].searchParams.get('order')).toBe('year.asc,quarter.asc,rank.asc,player_id.asc');
    expect(tables.map((t) => [t.season, t.leaders])).toEqual([['2026-Q3', ['a', 'b']], ['2026-Q4', ['c']]]);
    expect(tables[0].standings[2]).toEqual({
      playerId: 'c', rank: 3, matches: 6, wins: 0, draws: 0, losses: 6, points: 6, gamesFor: 10, gamesAgainst: 36,
      winRate: 0, gameDifference: -26, gameDifferencePerMatch: -26 / 6, pointsToNextPosition: 12, meetsMinimum: true,
    });
    expect(tables[1].standings.map((s) => [s.playerId, s.pointsToNextPosition, s.meetsMinimum]))
      .toEqual([['c', null, false], ['a', 4, false]]);
  });

  it('reads past the API row cap', async () => {
    const many = (i: number) => standing(2026, 1 + Math.floor(i / 600), `p${String(i % 600).padStart(4, '0')}`, (i % 600) + 1, 1, 0, 6, 0);
    const { client, requests } = capped(1200, 1000, many);
    const tables = await getGroupSeasonStandings(client, GROUP);
    expect(requests).toHaveLength(2);
    expect(tables.map((t) => t.standings.length)).toEqual([600, 600]);
  });

  it('rejects a malformed group id before any request', async () => {
    const { client, requests } = capped(1, 10, (i) => rows[i]);
    await expect(getGroupSeasonStandings(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe('getGroupSeasonAwards', () => {
  const award = (year: number, quarter: number, kind: string, player: string, evidence: object, week: string | null = null) => ({
    year, quarter, award: kind, player_id: player, week_start: week, evidence,
    granted_at: '2026-04-08T10:00:00.123456+00:00',
  });
  // In the database's order: award names alphabetically.
  const rows = [
    award(2026, 3, 'champion', 'a', { rank: 1, points: 18, matches: 6 }),
    award(2026, 3, 'most_matches', 'b', { matches: 6 }),
    award(2026, 3, 'most_matches', 'a', { matches: 6 }),
    award(2026, 3, 'unbeaten_week', 'a', { matches: 3 }, '2026-07-06'),
    award(2026, 3, 'podium', 'a', { rank: 1, points: 18, matches: 6 }),
    award(2026, 4, 'most_matches', 'c', { matches: 2 }),
  ];

  it('groups the stored awards by quarter in display order', async () => {
    const { client, requests } = capped(rows.length, 1000, (i) => rows[i]);
    const seasons = await getGroupSeasonAwards(client, GROUP);
    expect(requests[0].pathname.endsWith('/group_season_awards')).toBe(true);
    expect(seasons.map((s) => s.season)).toEqual(['2026-Q3', '2026-Q4']);
    expect(seasons[0].awards.map((a) => [a.award, a.playerId, a.weekStart])).toEqual([
      ['champion', 'a', null], ['podium', 'a', null], ['unbeaten_week', 'a', '2026-07-06'],
      ['most_matches', 'a', null], ['most_matches', 'b', null],
    ]);
    expect(seasons[0].awards[0]).toEqual({
      award: 'champion', playerId: 'a', weekStart: null, evidence: { rank: 1, points: 18, matches: 6 },
      grantedAt: '2026-04-08T10:00:00.123Z',
    });
  });

  it('rejects an unknown award or a malformed group id', async () => {
    const bad = capped(1, 10, () => award(2026, 3, 'mvp', 'a', {}));
    await expect(getGroupSeasonAwards(bad.client, GROUP)).rejects.toThrow();
    const { client, requests } = capped(1, 10, (i) => rows[i]);
    await expect(getGroupSeasonAwards(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});
