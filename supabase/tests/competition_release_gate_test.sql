BEGIN;

SELECT plan(19);

-- MAR-330 (release gate of MAR-246): two gaps the other suites leave open.
--   1. Retried writes through create_match and update_match (the RPCs MCP
--      and the native apps call) don't count a match twice in Elo, standings
--      or awards.
--   2. Switching seasons off keeps every stored projection and keeps
--      counting new matches; switching them back on grants nothing twice.
-- The full checklist is plans/competition-release-gate.md.

INSERT INTO auth.users (id, email)
VALUES ('10000000-0000-0000-0000-000000003301', 'gate-admin@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000003301', 'Gate group', 'G', 'GATE01', '10000000-0000-0000-0000-000000003301');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000003301', '10000000-0000-0000-0000-000000003301', 'admin');

CREATE FUNCTION pg_temp.p(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((3300 + n)::text, 12, '0'))::uuid;
$function$;

INSERT INTO public.players (id, name, emoji, group_id)
SELECT pg_temp.p(n), 'Player ' || n, 'P', '20000000-0000-0000-0000-000000003301'
FROM generate_series(1, 6) AS n;

-- A closed quarter of history: eight matches in Q1 2026.
INSERT INTO public.matches (group_id, created_by, date, team1, team2, sets, finished_at)
SELECT '20000000-0000-0000-0000-000000003301', '10000000-0000-0000-0000-000000003301',
  timestamptz '2026-01-05 19:00Z' + make_interval(days => 7 * i),
  CASE WHEN i % 2 = 0 THEN ARRAY[pg_temp.p(1), pg_temp.p(2)] ELSE ARRAY[pg_temp.p(1), pg_temp.p(3)] END,
  CASE WHEN i % 2 = 0 THEN ARRAY[pg_temp.p(3), pg_temp.p(4)] ELSE ARRAY[pg_temp.p(2), pg_temp.p(4)] END,
  CASE WHEN i % 3 = 0 THEN '[{"team1Score":4,"team2Score":6}]' ELSE '[{"team1Score":6,"team2Score":3}]' END::jsonb,
  timestamptz '2026-01-05 20:00Z' + make_interval(days => 7 * i)
FROM generate_series(0, 7) AS i;

CREATE FUNCTION pg_temp.in_sync() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $function$
  SELECT (public.reconcile_group_projections('20000000-0000-0000-0000-000000003301') ->> 'inSync')::boolean;
$function$;

-- Everything stored for the group: rating events, standings, awards and projection state.
CREATE FUNCTION pg_temp.digest() RETURNS text LANGUAGE sql SECURITY DEFINER AS $function$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(r::text, ',' ORDER BY r.sequence, r.player_id)
     FROM public.group_rating_events AS r WHERE r.group_id = '20000000-0000-0000-0000-000000003301'),
    (SELECT string_agg(s::text, ',' ORDER BY s.year, s.quarter, s.player_id)
     FROM public.group_season_standings AS s WHERE s.group_id = '20000000-0000-0000-0000-000000003301'),
    (SELECT string_agg(a::text, ',' ORDER BY a.year, a.quarter, a.award, a.player_id, a.week_start)
     FROM public.group_season_awards AS a WHERE a.group_id = '20000000-0000-0000-0000-000000003301'),
    (SELECT p::text FROM public.group_projections AS p WHERE p.group_id = '20000000-0000-0000-0000-000000003301')
  ));
$function$;

CREATE FUNCTION pg_temp.seasons_enabled() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $function$
  SELECT seasons_enabled FROM public.groups WHERE id = '20000000-0000-0000-0000-000000003301';
$function$;

CREATE FUNCTION pg_temp.rating_events(p_match uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $function$
  SELECT count(*) FROM public.group_rating_events WHERE match_id = p_match;
$function$;

-- A create_match request between p1/p2 and p(a)/p(b).
CREATE FUNCTION pg_temp.create_request(p_key text, a int, b int) RETURNS jsonb LANGUAGE sql AS $function$
  SELECT jsonb_build_object(
    'groupId', '20000000-0000-0000-0000-000000003301',
    'team1', jsonb_build_array(pg_temp.p(1), pg_temp.p(2)),
    'team2', jsonb_build_array(pg_temp.p(a), pg_temp.p(b)),
    'sets', '[{"team1Score": 6, "team2Score": 4}]'::jsonb,
    'idempotencyKey', p_key
  );
$function$;

-- Security definer so the signed-in caller can read the version for the request.
CREATE FUNCTION pg_temp.version(p_match uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $function$
  SELECT revision FROM native_private.match_state WHERE match_id = p_match;
$function$;

CREATE TEMP TABLE saved (name text PRIMARY KEY, value text);
GRANT ALL ON saved TO authenticated;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000003301';

-- ------------------------------------------------------------
-- 1. Retried writes count once
-- ------------------------------------------------------------
INSERT INTO saved
SELECT 'created', public.create_match(pg_temp.create_request('gate-create-0001', 3, 4)) #>> '{match,id}';
INSERT INTO saved VALUES ('after create', pg_temp.digest());

SELECT is(
  public.create_match(pg_temp.create_request('gate-create-0001', 3, 4)) ->> 'status',
  'replayed',
  'a retried create_match replays the saved match'
);
SELECT is(pg_temp.digest(), (SELECT value FROM saved WHERE name = 'after create'),
  'the retry leaves Elo, standings and awards as they were');
SELECT is(pg_temp.rating_events((SELECT value::uuid FROM saved WHERE name = 'created')), 4::bigint,
  'the match has one rating event per player, not two');
SELECT ok(pg_temp.in_sync(), 'after the retried create, the projection equals a fresh replay');

-- Flip the score through update_match, then retry the same request.
INSERT INTO saved VALUES ('version', pg_temp.version((SELECT value::uuid FROM saved WHERE name = 'created'))::text);
CREATE FUNCTION pg_temp.update_request() RETURNS jsonb LANGUAGE sql AS $function$
  SELECT jsonb_build_object(
    'groupId', '20000000-0000-0000-0000-000000003301',
    'matchId', (SELECT value FROM saved WHERE name = 'created'),
    'expectedVersion', (SELECT value::bigint FROM saved WHERE name = 'version'),
    'patch', '{"sets": [{"team1Score": 3, "team2Score": 6}]}'::jsonb,
    'idempotencyKey', 'gate-update-0001'
  );
$function$;

SELECT is(public.update_match(pg_temp.update_request()) ->> 'status', 'updated', 'update_match corrects the score');
INSERT INTO saved VALUES ('after update', pg_temp.digest());
SELECT isnt((SELECT value FROM saved WHERE name = 'after update'), (SELECT value FROM saved WHERE name = 'after create'),
  'the correction changes the projection');
SELECT is(public.update_match(pg_temp.update_request()) ->> 'status', 'replayed', 'a retried update_match replays');
SELECT is(pg_temp.digest(), (SELECT value FROM saved WHERE name = 'after update'),
  'the retried correction leaves Elo, standings and awards as they were');
SELECT ok(pg_temp.in_sync(), 'after the retried update, the projection equals a fresh replay');

-- ------------------------------------------------------------
-- 2. Opt-out keeps the history and keeps counting
-- ------------------------------------------------------------
INSERT INTO saved VALUES ('before opt-out', pg_temp.digest());
UPDATE public.groups SET seasons_enabled = false WHERE id = '20000000-0000-0000-0000-000000003301';
SELECT is(pg_temp.seasons_enabled(), false, 'the admin switches seasons off');

SELECT is(pg_temp.digest(), (SELECT value FROM saved WHERE name = 'before opt-out'),
  'switching seasons off deletes or rewrites no rating event, standing or award');

-- p5 and p6 play their first match while seasons are off.
INSERT INTO saved
SELECT 'while off', public.create_match(pg_temp.create_request('gate-create-0002', 5, 6)) #>> '{match,id}';
SELECT is(pg_temp.rating_events((SELECT value::uuid FROM saved WHERE name = 'while off')), 4::bigint,
  'a match recorded while seasons are off still moves Elo');

RESET ROLE;
SELECT is(
  (SELECT count(*) FROM public.group_season_standings
   WHERE group_id = '20000000-0000-0000-0000-000000003301' AND player_id IN (pg_temp.p(5), pg_temp.p(6))),
  2::bigint,
  'and counts in its quarter''s standings'
);
SELECT ok(pg_temp.in_sync(), 'while seasons are off, the projection equals a fresh replay');
SELECT is(
  (SELECT count(*) FROM public.group_season_awards
   WHERE group_id = '20000000-0000-0000-0000-000000003301' AND (year, quarter) = (2026, 1)) > 0,
  true,
  'the closed quarter keeps its awards while seasons are off'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000003301';
INSERT INTO saved VALUES ('before re-enable', pg_temp.digest());
UPDATE public.groups SET seasons_enabled = true WHERE id = '20000000-0000-0000-0000-000000003301';
SELECT is(pg_temp.seasons_enabled(), true, 'the admin switches seasons back on');

SELECT is(pg_temp.digest(), (SELECT value FROM saved WHERE name = 'before re-enable'),
  'switching seasons back on grants nothing twice and rewrites nothing');
RESET ROLE;
SELECT ok(pg_temp.in_sync(), 'after re-enabling, the projection equals a fresh replay');
SELECT is(
  (SELECT count(*) FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000003301'),
  10::bigint,
  'the group holds the eight seeded matches and the two recorded ones, nothing duplicated'
);

SELECT * FROM finish();
ROLLBACK;
