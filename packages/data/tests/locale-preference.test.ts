import { describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { getMyLocalePreference, getUserLocalePreference, setMyLocalePreference } from '../src/queries';
import { localePreferenceSchema, SUPPORTED_LOCALES } from '../src/contracts';

/** A PostgREST stub that records each request and answers with `rows`. */
function stub(rows: object[] = []) {
  const requests: { url: URL; method: string; headers: Headers; body: unknown }[] = [];
  const client = createClient('https://example.supabase.co', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      requests.push({ url: new URL(String(input)), method: init?.method ?? 'GET', headers: new Headers(init?.headers), body });
      return init?.method === 'POST' ? new Response(null, { status: 201 }) : Response.json(rows);
    } },
  });
  return { client, requests };
}

describe('locale preference contract', () => {
  it('accepts the supported codes and null (Automático), nothing else', () => {
    expect(SUPPORTED_LOCALES).toEqual(['es', 'en']);
    for (const code of [...SUPPORTED_LOCALES, null]) expect(localePreferenceSchema.parse(code)).toBe(code);
    for (const code of ['fr', 'EN', 'es-ES', '', undefined]) expect(localePreferenceSchema.safeParse(code).success).toBe(false);
  });
});

describe('getMyLocalePreference', () => {
  it('reads Automático (null) for an account that never chose a language', async () => {
    const { client, requests } = stub([]);
    expect(await getMyLocalePreference(client)).toBeNull();
    expect(requests).toHaveLength(1);
    expect(requests[0].url.pathname).toBe('/rest/v1/user_preferences');
    expect(requests[0].url.searchParams.get('select')).toBe('locale');
  });

  it('reads the saved language', async () => {
    expect(await getMyLocalePreference(stub([{ locale: 'en' }]).client)).toBe('en');
    expect(await getMyLocalePreference(stub([{ locale: null }]).client)).toBeNull();
  });

  it('falls back to Automático for a code this build does not know', async () => {
    expect(await getMyLocalePreference(stub([{ locale: 'fr' }]).client)).toBeNull();
  });

  it('throws rather than pick a row when it can see several (not a user client)', async () => {
    await expect(getMyLocalePreference(stub([{ locale: 'en' }, { locale: 'es' }]).client)).rejects.toThrow();
  });
});

describe('getUserLocalePreference', () => {
  it('reads one user\'s row by ID, for a service-role client', async () => {
    const { client, requests } = stub([{ locale: 'en' }]);
    expect(await getUserLocalePreference(client, 'user-1')).toBe('en');
    expect(requests).toHaveLength(1);
    expect(requests[0].url.pathname).toBe('/rest/v1/user_preferences');
    expect(requests[0].url.searchParams.get('select')).toBe('locale');
    expect(requests[0].url.searchParams.get('user_id')).toBe('eq.user-1');
  });

  it('reads Automático (null) without a row, and for an unknown code', async () => {
    expect(await getUserLocalePreference(stub([]).client, 'user-1')).toBeNull();
    expect(await getUserLocalePreference(stub([{ locale: 'fr' }]).client, 'user-1')).toBeNull();
  });
});

describe('setMyLocalePreference', () => {
  it('upserts only the locale onto the caller\'s row', async () => {
    const { client, requests } = stub();
    await setMyLocalePreference(client, 'en');
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe('POST');
    expect(request.url.pathname).toBe('/rest/v1/user_preferences');
    expect(request.url.searchParams.get('on_conflict')).toBe('user_id');
    expect(request.headers.get('Prefer')).toContain('resolution=merge-duplicates');
    expect(request.body).toEqual({ locale: 'en' });
  });

  it('sets it back to Automático with null', async () => {
    const { client, requests } = stub();
    await setMyLocalePreference(client, null);
    expect(requests[0].body).toEqual({ locale: null });
  });

  it('refuses unsupported codes before any request', async () => {
    const { client, requests } = stub();
    // @ts-expect-error not a supported code
    await expect(setMyLocalePreference(client, 'fr')).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});
