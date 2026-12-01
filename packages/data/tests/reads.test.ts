import { describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { getGroupElo, getMemberGroup, listAllGroupMatches, listGroupMatchesPage, listGroupPlayers, listMatches } from '../src/queries';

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
  const players = ['a', 'b', 'c', 'd', 'e', 'f'];
  const eloRow = (i: number) => ({
    id: `e${String(i).padStart(5, '0')}`, group_id: GROUP,
    // Newest first, like the API: row 0 is the latest match.
    date: new Date(Date.UTC(2027, 0, 1) - i * 86_400_000).toISOString(),
    created_at: '2026-01-01T00:00:00Z',
    team1: [players[i % 6], players[(i + 1) % 6]], team2: [players[(i + 2) % 6], players[(i + 3) % 6]],
    sets: [{ team1Score: i % 3 ? 6 : 2, team2Score: 4 }],
  });

  const stub = (total: number, maxRows: number) => capped(total, maxRows, eloRow);

  it('replays the full history across capped pages, oldest first, scoped to the group', async () => {
    const { client, requests } = stub(1500, 1000);
    const elo = await getGroupElo(client, GROUP);
    expect(requests).toHaveLength(2);
    expect(requests.every((url) => url.searchParams.get('group_id') === `eq.${GROUP}`)).toBe(true);
    expect(elo.groupId).toBe(GROUP);
    expect(new Set(elo.events.map((e) => e.matchId)).size).toBe(1500);
    expect(elo.events[0]).toMatchObject({ matchId: 'e01499', sequence: 0, ratingBefore: 1500 });
    expect(elo.ratings.reduce((sum, r) => sum + r.matches, 0)).toBe(1500 * 4);
    expect(elo.ratings.every((r) => !r.provisional)).toBe(true);
  });

  it('skips a live match until it is finished, like the database replay', async () => {
    // Row 0 (the newest) is still being scored; rows without the column count as finished.
    const { client } = capped(3, 10, (i) => ({ ...eloRow(i), ...(i === 0 ? { finished_at: null } : {}),
      ...(i === 1 ? { finished_at: '2026-12-31T00:00:00Z' } : {}) }));
    const elo = await getGroupElo(client, GROUP);
    expect([...new Set(elo.events.map((e) => e.matchId))]).toEqual(['e00002', 'e00001']);
  });

  it('rejects a malformed group id before any request', async () => {
    const { client, requests } = stub(1, 10);
    await expect(getGroupElo(client, `${GROUP},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});
