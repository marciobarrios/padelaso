import { describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { roundRating } from '@padelaso/domain/elo';
import { getGroupCompetition, getGroupElo, getGroupSeasonAwards, getGroupSeasonSnapshots, getGroupSeasonStandings, getGroupInvitePreview, getMemberGroup, getMemberGroupSettings, isUuid, listAllGroupMatches, listGroupMatchesPage, listGroupPlayers, listMatches } from '../src/queries';

const GROUP = '33333333-3333-4333-8333-333333333333';
const PLAYER = '44444444-4444-4444-8444-444444444444';
const row = (i: number) => ({ id: `m${i}`, date: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z',
  group_id: GROUP, team1: [PLAYER], team2: ['p2'], sets: [{ team1Score: 6, team2Score: 4 }] });

/**
 * A PostgREST stub that caps every response at `maxRows`, like the API's max_rows setting.
 * `total` and `makeRow` may depend on how many requests came before, to model writes between pages.
 */
function capped(total: number | ((request: number) => number), maxRows: number,
  makeRow: (i: number, request: number) => object = row) {
  const requests: URL[] = [];
  const client = createClient('https://example.supabase.co', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      const request = requests.push(url) - 1;
      const count = typeof total === 'number' ? total : total(request);
      const from = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? count);
      const end = Math.min(from + limit - 1, from + maxRows - 1, count - 1);
      const rows = Array.from({ length: Math.max(0, end - from + 1) }, (_, i) => makeRow(from + i, request));
      return Response.json(rows, { headers: { 'Content-Range': `${from}-${end}/${count}` } });
    } },
  });
  return { client, requests };
}

/** An RPC stub that answers every request with `body`. */
function rpcClient(body: unknown) {
  const requests: { url: URL; body: unknown }[] = [];
  const client = createClient('https://example.supabase.co', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      requests.push({ url: new URL(String(input)), body: JSON.parse(String(init?.body)) });
      return Response.json(body);
    } },
  });
  return { client, requests };
}

/**
 * A projection that a write replaces after the first response: table reads
 * come in pages of `maxRows` (the API's max_rows), an RPC returns every row.
 * Reading in pages would mix `before` and `after`.
 */
function rewrittenDuringRead(before: object[], after: object[], maxRows = 1000) {
  const requests: URL[] = [];
  const client = createClient('https://example.supabase.co', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const rows = requests.push(url) === 1 ? before : after;
      if (init?.method === 'POST') return Response.json(rows);
      const from = Number(url.searchParams.get('offset') ?? 0);
      const end = Math.min(from + maxRows, rows.length) - 1;
      return Response.json(rows.slice(from, end + 1), { headers: { 'Content-Range': `${from}-${end}/${rows.length}` } });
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

  // MAR-252: offset paging over newest-first order shifts every row down by one when a match
  // is recorded between two page reads, so the last match of a page came back on the next one.
  it('never returns a match twice when one is recorded between pages', async () => {
    const { client, requests } = capped((request) => (request === 0 ? 1001 : 1002), 1000,
      (i, request) => (request === 0 ? row(i) : i === 0 ? row(-1) : row(i - 1)));
    const ids = (await listMatches(client, GROUP)).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(Array.from({ length: 1001 }, (_, i) => `m${i}`)));
    expect(requests).toHaveLength(2);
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

  // MAR-262: paging by offset let a write between two pages mix two replays in one read.
  it('reads the whole history in one request, so a write during the read cannot mix two replays', async () => {
    const before = Array.from({ length: 1500 * 4 }, (_, i) => ratingRow(i));
    const after = before.map((row) => ({ ...row, rating_after: row.rating_after + 100 }));
    const { client, requests } = rewrittenDuringRead(before, after);
    const elo = await getGroupElo(client, GROUP);
    expect(elo.events.map((e) => e.ratingAfter)).toEqual(before.map((row) => roundRating(row.rating_after)));
    expect(requests).toHaveLength(1);
    expect(requests[0].pathname.endsWith('/rpc/get_group_rating_events')).toBe(true);
    expect(elo.groupId).toBe(GROUP);
    expect(elo.ratings.map((r) => [r.playerId, r.matches, r.provisional, r.lastMatchId]))
      .toEqual([['a', 1500, false, 'm01499'], ['b', 1500, false, 'm01499'], ['c', 1500, false, 'm01499'], ['d', 1500, false, 'm01499']]);
  });

  it('rounds like the replay engine and drops the microseconds Postgres sends', async () => {
    const { client } = rpcClient([0, 1, 2, 3].map(ratingRow));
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
    const { client } = rpcClient([]);
    expect(await getGroupElo(client, GROUP)).toEqual({ groupId: GROUP, ratings: [], events: [] });
  });

  it('rejects a malformed group id before any request', async () => {
    const { client, requests } = rpcClient([]);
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
    const { client } = rpcClient(rows);
    const tables = await getGroupSeasonStandings(client, GROUP);
    expect(tables.map((t) => [t.season, t.leaders])).toEqual([['2026-Q3', ['a', 'b']], ['2026-Q4', ['c']]]);
    expect(tables[0].standings[2]).toEqual({
      playerId: 'c', rank: 3, matches: 6, wins: 0, draws: 0, losses: 6, points: 6, gamesFor: 10, gamesAgainst: 36,
      winRate: 0, gameDifference: -26, gameDifferencePerMatch: -26 / 6, pointsToNextPosition: 12, meetsMinimum: true,
    });
    expect(tables[1].standings.map((s) => [s.playerId, s.pointsToNextPosition, s.meetsMinimum]))
      .toEqual([['c', null, false], ['a', 4, false]]);
  });

  it('reads every quarter in one request, so a write during the read cannot mix two replays (MAR-262)', async () => {
    const many = Array.from({ length: 1200 }, (_, i) =>
      standing(2026, 1 + Math.floor(i / 600), `p${String(i % 600).padStart(4, '0')}`, (i % 600) + 1, 1, 0, 6, 0));
    const after = many.map((row) => ({ ...row, points: row.points + 3 }));
    const { client, requests } = rewrittenDuringRead(many, after);
    const tables = await getGroupSeasonStandings(client, GROUP);
    expect(tables.flatMap((t) => t.standings.map((s) => s.points))).toEqual(many.map((row) => row.points));
    expect(requests).toHaveLength(1);
    expect(requests[0].pathname.endsWith('/rpc/get_group_season_standings')).toBe(true);
    expect(tables.map((t) => t.standings.length)).toEqual([600, 600]);
  });

  it('rejects a malformed group id before any request', async () => {
    const { client, requests } = rpcClient([]);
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

  it('leaves out an award this version does not know (MAR-784)', async () => {
    const newer = [...rows.slice(0, 5), award(2026, 3, 'future_award', 'a', { anything: true }), rows[5]];
    const read = (stored: object[]) => getGroupSeasonAwards(capped(stored.length, 1000, (i) => stored[i]).client, GROUP);
    expect(await read(newer)).toEqual(await read(rows));
  });

  it('rejects a damaged award or a malformed group id', async () => {
    for (const damaged of [{ ...rows[0], award: null }, { ...rows[0], player_id: null }]) {
      await expect(getGroupSeasonAwards(capped(1, 10, () => damaged).client, GROUP)).rejects.toThrow();
    }
    const { client, requests } = capped(1, 10, (i) => rows[i]);
    await expect(getGroupSeasonAwards(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe('getGroupSeasonSnapshots', () => {
  const standing = (player: string, rank: number, points: number) => ({ playerId: player, rank, matches: 7,
    wins: points === 15 ? 4 : 3, draws: 0, losses: points === 15 ? 3 : 4, points, gamesFor: 30, gamesAgainst: 30 });
  const snapshot = (version: number, champions: string[]) => ({
    year: 2026, quarter: 3, version, kind: version === 1 ? 'closure' : 'correction',
    correction_id: version === 1 ? null : '77777777-7777-4777-8777-777777777777', rule_version: 1,
    taken_at: '2026-10-07T22:00:00.123456+00:00',
    standings: champions[0] === 'a'
      ? [standing('a', 1, 15), standing('b', 1, 15), standing('c', 3, 13)]
      : [standing('c', 1, 15), standing('a', 2, 13), standing('b', 2, 13)],
    awards: [
      ...champions.map((player) => ({ award: 'podium', playerId: player, weekStart: null,
        evidence: { rank: 1, points: 15, matches: 7 }, grantedAt: '2026-07-20T10:00:00Z' })),
      { award: 'most_matches', playerId: 'a', weekStart: null, evidence: { matches: 7 }, grantedAt: '2026-10-07T22:00:00.5+00:00' },
      ...[...champions].reverse().map((player) => ({ award: 'champion', playerId: player, weekStart: null,
        evidence: { rank: 1, points: 15, matches: 7 }, grantedAt: '2026-07-20T10:00:00.123456+00:00' })),
    ],
  });
  const rows = [snapshot(1, ['a', 'b']), snapshot(2, ['c'])];

  it('reads every version of every closed season, oldest first', async () => {
    const { client, requests } = capped(rows.length, 1000, (i) => rows[i]);
    const snapshots = await getGroupSeasonSnapshots(client, GROUP);
    expect(requests[0].pathname.endsWith('/group_season_snapshots')).toBe(true);
    expect(requests[0].searchParams.get('order')).toBe('year.asc,quarter.asc,version.asc');
    expect(snapshots.map((s) => [s.season, s.version, s.kind, s.champions])).toEqual([
      ['2026-Q3', 1, 'closure', ['a', 'b']],
      ['2026-Q3', 2, 'correction', ['c']],
    ]);
    const [closure, correction] = snapshots;
    expect(closure.takenAt).toBe('2026-10-07T22:00:00.123Z');
    expect(closure.correctionId).toBeNull();
    expect(correction.correctionId).toBe('77777777-7777-4777-8777-777777777777');
    // The same table shape as getGroupSeasonStandings: shared ranks, leaders.
    expect(closure.standings.season).toBe('2026-Q3');
    expect(closure.standings.standings.map((s) => [s.playerId, s.rank])).toEqual([['a', 1], ['b', 1], ['c', 3]]);
    expect(closure.standings.leaders).toEqual(['a', 'b']);
    // Awards in display order, granted times in milliseconds.
    expect(closure.awards.map((a) => [a.award, a.playerId, a.grantedAt])).toEqual([
      ['champion', 'a', '2026-07-20T10:00:00.123Z'], ['champion', 'b', '2026-07-20T10:00:00.123Z'],
      ['podium', 'a', '2026-07-20T10:00:00.000Z'], ['podium', 'b', '2026-07-20T10:00:00.000Z'],
      ['most_matches', 'a', '2026-10-07T22:00:00.500Z'],
    ]);
    // Champions and podium come from the award holders, by player id within a rank.
    expect(closure.podium).toEqual([{ playerId: 'a', rank: 1, points: 15 }, { playerId: 'b', rank: 1, points: 15 }]);
  });

  it('leaves out an award this version does not know (MAR-784)', async () => {
    const future = { award: 'future_award', playerId: 'a', weekStart: null, evidence: {}, grantedAt: '2026-07-20T10:00:00Z' };
    const newer = rows.map((r) => ({ ...r, awards: [future, ...r.awards] }));
    const read = (stored: object[]) => getGroupSeasonSnapshots(capped(stored.length, 1000, (i) => stored[i]).client, GROUP);
    expect(await read(newer)).toEqual(await read(rows));
  });

  it('rejects an unknown kind, a damaged award or a malformed group id', async () => {
    const damagedAwards = [{ ...rows[0].awards[0], playerId: null }];
    for (const damaged of [{ ...rows[0], kind: 'draft' }, { ...rows[0], awards: damagedAwards }]) {
      await expect(getGroupSeasonSnapshots(capped(1, 10, () => damaged).client, GROUP)).rejects.toThrow();
    }
    const { client, requests } = capped(1, 10, (i) => rows[i]);
    await expect(getGroupSeasonSnapshots(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe('getGroupCompetition', () => {
  const SEASON = '55555555-5555-4555-8555-555555555555';
  const seasons = {
    groupId: GROUP, timezone: 'Europe/Madrid', seasonsEnabled: true,
    seasons: [{
      id: SEASON, year: 2026, quarter: 4, startsOn: '2026-10-01', endsOn: '2026-12-31', timezone: 'Europe/Madrid',
      startsAt: '2026-09-30T22:00:00+00:00', endsAt: '2026-12-31T23:00:00+00:00', closesAt: '2027-01-07T23:00:00+00:00',
      ruleVersion: 1, status: 'active', backfilledAt: null, closedAt: null, correctedAt: null,
    }],
  };
  // As public.get_group_competition sends them: numeric actual as 1.0, timestamps with microseconds.
  const ratingEvents = ['a', 'b', 'c', 'd'].map((player, slot) => ({
    match_id: 'm1', player_id: player, sequence: 0, team: slot < 2 ? 1 : 2, result: slot < 2 ? 'win' : 'loss',
    actual: slot < 2 ? 1.0 : 0.0, played_at: '2026-11-20T19:00:00.123456+00:00', team_rating: 1500,
    opponent_rating: 1500, expected: 0.5, k: 64, provisional: true, match_number: 1,
    rating_before: 1500, rating_after: slot < 2 ? 1532 : 1468,
  }));
  const standings = ['a', 'b', 'c', 'd'].map((player, slot) => ({
    year: 2026, quarter: 4, player_id: player, rank: slot < 2 ? 1 : 3, matches: 1, wins: slot < 2 ? 1 : 0, draws: 0,
    losses: slot < 2 ? 0 : 1, points: slot < 2 ? 3 : 1, games_for: slot < 2 ? 6 : 3, games_against: slot < 2 ? 3 : 6,
  }));
  const awards = ['d', 'a'].map((player) => ({
    year: 2026, quarter: 4, award: 'most_matches', player_id: player, week_start: null, evidence: { matches: 1 },
    granted_at: '2026-11-20T19:00:01.654321+00:00',
  }));

  it('maps the one RPC exactly as the separate table reads', async () => {
    const { client, requests } = rpcClient({ status: 'found', seasons, ratingEvents, standings, awards });
    const result = await getGroupCompetition(client, GROUP);
    expect(requests).toHaveLength(1);
    expect(requests[0].url.pathname.endsWith('/rpc/get_group_competition')).toBe(true);
    expect(requests[0].body).toEqual({ p_group_id: GROUP });

    const table = <T extends object>(rows: T[]) => capped(rows.length, 1000, (i) => rows[i]).client;
    expect(result).toEqual({
      status: 'found',
      seasons,
      elo: await getGroupElo(rpcClient(ratingEvents).client, GROUP),
      standings: await getGroupSeasonStandings(rpcClient(standings).client, GROUP),
      awards: await getGroupSeasonAwards(table(awards), GROUP),
    });
    if (result.status !== 'found') throw new Error('expected found');
    expect(result.elo.ratings.map((r) => [r.playerId, r.rating, r.provisional])).toEqual([
      ['a', 1532, true], ['b', 1532, true], ['c', 1468, true], ['d', 1468, true],
    ]);
  });

  it('passes a missing group through and rejects anything else', async () => {
    const missing = { status: 'rejected', code: 'GROUP_NOT_FOUND', message: 'Group not found.' };
    expect(await getGroupCompetition(rpcClient(missing).client, GROUP)).toEqual(missing);
    await expect(getGroupCompetition(rpcClient({ status: 'found', seasons }).client, GROUP)).rejects.toThrow();
  });

  it('rejects a malformed group id before any request', async () => {
    const { client, requests } = rpcClient({});
    await expect(getGroupCompetition(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe('isUuid', () => {
  it('accepts exactly the IDs the queries accept', async () => {
    const malformed = '11111111-1111-1111-1111-111111111111';
    expect(isUuid(GROUP)).toBe(true);
    expect(isUuid(malformed)).toBe(false);
    await expect(getMemberGroup(createClient('http://127.0.0.1:1', 'key'), malformed)).rejects.toThrow();
  });
});

describe('getMemberGroupSettings', () => {
  function stub(rows: object[]) {
    const requests: URL[] = [];
    const client = createClient('https://example.supabase.co', 'anon', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (input) => {
        requests.push(new URL(String(input)));
        return Response.json(rows);
      } },
    });
    return { client, requests };
  }

  it('reads the group with its season settings from the group row', async () => {
    const { client, requests } = stub([
      { id: GROUP, name: 'Martes', emoji: '🎾', timezone: 'Atlantic/Canary', seasons_enabled: false },
    ]);
    await expect(getMemberGroupSettings(client, GROUP)).resolves.toEqual({
      id: GROUP, name: 'Martes', emoji: '🎾', timezone: 'Atlantic/Canary', seasonsEnabled: false,
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].pathname).toBe('/rest/v1/groups');
    expect(requests[0].searchParams.get('select')).toBe('id,name,emoji,timezone,seasons_enabled');
    expect(requests[0].searchParams.get('id')).toBe(`eq.${GROUP}`);
  });

  it('is null for a group the caller cannot see', async () => {
    const { client } = stub([]);
    await expect(getMemberGroupSettings(client, GROUP)).resolves.toBeNull();
  });
});

describe('getGroupInvitePreview', () => {
  it('reads the display fields of the invited group', async () => {
    const { client, requests } = rpcClient([{ name: 'Los del jueves', emoji: '🎾', member_count: 4 }]);
    expect(await getGroupInvitePreview(client, ' abc123 ', '203.0.113.1')).toEqual({ name: 'Los del jueves', emoji: '🎾', memberCount: 4 });
    expect(requests[0].url.pathname.endsWith('/rpc/get_group_invite_preview')).toBe(true);
    expect(requests[0].body).toEqual({ code: 'ABC123', visitor: '203.0.113.1' });
  });

  it('returns null for an unknown code', async () => {
    expect(await getGroupInvitePreview(rpcClient([]).client, 'ABC123', '203.0.113.1')).toBeNull();
  });

  it('never sends something that cannot be a code', async () => {
    const { client, requests } = rpcClient([]);
    expect(await getGroupInvitePreview(client, 'ABC,or', '203.0.113.1')).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
