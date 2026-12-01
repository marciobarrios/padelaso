import { describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import fixture from '../fixtures/group-seasons.json';
import { groupSeasonsSchema } from '../src/contracts';
import { mapGroup, mapMatch } from '../src/mappers';
import { finishMatch, getGroupSeasons, setGroupSeasonsEnabled } from '../src/queries';

const GROUP = fixture.groupId;
const MATCH = '55555555-5555-4555-8555-555555555555';

function client(payload: unknown, requests: Request[] = [], status = 200) {
  return createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      requests.push(new Request(input, init));
      return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
    } },
  });
}

describe('group seasons contract', () => {
  it('parses the payload get_group_seasons returns (captured from Postgres)', () => {
    const parsed = groupSeasonsSchema.parse(fixture);
    expect(parsed.seasons.map((s) => [`${s.year}-Q${s.quarter}`, s.status])).toEqual([
      ['2026-Q3', 'closed'], ['2026-Q4', 'active'],
    ]);
  });

  it('says when a season was last corrected (MAR-255)', () => {
    const parsed = groupSeasonsSchema.parse(fixture);
    expect(parsed.seasons.map((s) => s.correctedAt)).toEqual(['2026-12-01T13:42:07.215983+00:00', null]);
  });

  it('reads a payload from before correctedAt existed as never corrected', () => {
    const older = structuredClone(fixture) as { seasons: Record<string, unknown>[] };
    for (const season of older.seasons) delete season.correctedAt;
    expect(groupSeasonsSchema.parse(older).seasons.map((s) => s.correctedAt)).toEqual([null, null]);
  });

  it('rejects an unknown status', () => {
    const broken = structuredClone(fixture);
    broken.seasons[0].status = 'paused';
    expect(() => groupSeasonsSchema.parse(broken)).toThrow();
  });

  it('reads seasons through the RPC', async () => {
    const requests: Request[] = [];
    const seasons = await getGroupSeasons(client(fixture, requests), GROUP);
    expect(seasons.seasonsEnabled).toBe(true);
    expect(new URL(requests[0].url).pathname).toBe('/rest/v1/rpc/get_group_seasons');
    expect(await requests[0].json()).toEqual({ p_group_id: GROUP });
  });

  it('refuses IDs that are not UUIDs before calling the API', async () => {
    const requests: Request[] = [];
    await expect(getGroupSeasons(client(fixture, requests), 'nope')).rejects.toThrow();
    await expect(finishMatch(client('x', requests), `${MATCH},or`)).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });

  it('finishes a match and returns the finish time', async () => {
    const requests: Request[] = [];
    expect(await finishMatch(client('2026-11-30T15:00:00+00:00', requests), MATCH)).toBe('2026-11-30T15:00:00+00:00');
    expect(new URL(requests[0].url).pathname).toBe('/rest/v1/rpc/finish_match');
  });

  it('reports when RLS blocked a non-admin from changing seasons', async () => {
    await expect(setGroupSeasonsEnabled(client([]), GROUP, false)).rejects.toThrow('Only group admins');
    await expect(setGroupSeasonsEnabled(client([{ id: GROUP }]), GROUP, false)).resolves.toBeUndefined();
  });
});

describe('mappers', () => {
  const row = { id: MATCH, date: '2026-11-01T20:00:00Z', created_at: '2026-11-01T22:00:00Z', group_id: GROUP,
    team1: ['a', 'b'], team2: ['c', 'd'], sets: [{ team1Score: 6, team2Score: 4 }] };

  it('keeps the completion marker, null while live', () => {
    expect(mapMatch({ ...row, finished_at: '2026-11-01T22:00:00Z' }).finishedAt).toBe('2026-11-01T22:00:00Z');
    expect(mapMatch({ ...row, finished_at: null }).finishedAt).toBeNull();
  });

  it('maps the group timezone and opt-out', () => {
    expect(mapGroup({ id: GROUP, timezone: 'Europe/Madrid', seasons_enabled: false }))
      .toMatchObject({ timezone: 'Europe/Madrid', seasonsEnabled: false });
  });
});
