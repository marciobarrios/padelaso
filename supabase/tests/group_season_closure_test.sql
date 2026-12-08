BEGIN;

CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;

SELECT plan(50);

-- MAR-240: a quarter closes 7 local days after it ends. At closure its final
-- standings, champions, podium and awards are snapshotted once (version 1);
-- a later correction adds a version and never rewrites the earlier ones.
-- Seasons disabled pause closures; re-enabling takes them, as retroactive.
-- Closure runs on read (no scheduler), so the tests pass the instant.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000002401', 'closure-admin@example.com'),
  ('10000000-0000-0000-0000-000000002402', 'closure-member@example.com'),
  ('10000000-0000-0000-0000-000000002403', 'closure-outsider@example.com');

CREATE FUNCTION pg_temp.g(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('20000000-0000-0000-0000-%s', lpad((2400 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.p(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((2400 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('60000000-0000-0000-0000-%s', lpad((2400 + n)::text, 12, '0'))::uuid;
$function$;

-- Q3 2026 only: reads and triggers use the real clock, which closes later
-- quarters as time passes.
CREATE FUNCTION pg_temp.snapshots(p_group uuid) RETURNS integer LANGUAGE sql AS $function$
  SELECT count(*)::int FROM public.group_season_snapshots WHERE group_id = p_group AND year = 2026 AND quarter = 3;
$function$;

-- A snapshot's award holders, by rank then player.
CREATE FUNCTION pg_temp.holders(p_awards jsonb, p_award text) RETURNS jsonb LANGUAGE sql AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('playerId', a -> 'playerId', 'rank', a #> '{evidence,rank}',
    'points', a #> '{evidence,points}') ORDER BY (a #>> '{evidence,rank}')::int, a ->> 'playerId'), '[]')
  FROM jsonb_array_elements(p_awards) AS a WHERE a ->> 'award' = p_award;
$function$;

CREATE FUNCTION pg_temp.snap(p_group uuid, p_year int, p_quarter int, p_version int)
RETURNS public.group_season_snapshots LANGUAGE sql AS $function$
  SELECT * FROM public.group_season_snapshots
  WHERE group_id = p_group AND year = p_year AND quarter = p_quarter AND version = p_version;
$function$;

-- 1: the main group (Madrid). 2: seasons disabled. 3: a gap in its history.
-- 4: nobody reads it until weeks after its closure.
INSERT INTO public.groups (id, name, emoji, invite_code, created_by, timezone, seasons_enabled)
VALUES
  (pg_temp.g(1), 'Closure group', 'C', 'CLOS01', '10000000-0000-0000-0000-000000002401', 'Europe/Madrid', true),
  (pg_temp.g(2), 'Disabled group', 'D', 'CLOS02', '10000000-0000-0000-0000-000000002401', 'Europe/Madrid', false),
  (pg_temp.g(3), 'Gap group', 'G', 'CLOS03', '10000000-0000-0000-0000-000000002401', 'Europe/Madrid', true),
  (pg_temp.g(4), 'Late reader group', 'L', 'CLOS04', '10000000-0000-0000-0000-000000002401', 'Europe/Madrid', true),
  (pg_temp.g(7), 'Re-enabled group', 'E', 'CLOS07', '10000000-0000-0000-0000-000000002401', 'Europe/Madrid', false),
  (pg_temp.g(8), 'Disabling group', 'O', 'CLOS08', '10000000-0000-0000-0000-000000002401', 'Europe/Madrid', true);

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  (pg_temp.g(1), '10000000-0000-0000-0000-000000002401', 'admin'),
  (pg_temp.g(1), '10000000-0000-0000-0000-000000002402', 'member'),
  (pg_temp.g(2), '10000000-0000-0000-0000-000000002401', 'admin'),
  (pg_temp.g(3), '10000000-0000-0000-0000-000000002401', 'admin'),
  (pg_temp.g(4), '10000000-0000-0000-0000-000000002401', 'admin');

-- Group 1, Q3 2026 (Madrid): p1/p2 against p3/p4 six times, three wins each
-- (6-3), then a Q4 match on the boundary: 23:30 UTC on 30 September is
-- 01:30 on 1 October in Madrid.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
SELECT pg_temp.m(n), pg_temp.g(1), '10000000-0000-0000-0000-000000002401'::uuid,
  make_timestamptz(2026, 7, n * 7, 18, 0, 0, 'UTC'), make_timestamptz(2026, 7, n * 7, 19, 0, 0, 'UTC'),
  ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
  CASE WHEN n <= 3 THEN '[{"team1Score":6,"team2Score":3}]'::jsonb ELSE '[{"team1Score":3,"team2Score":6}]'::jsonb END,
  make_timestamptz(2026, 7, n * 7, 19, 0, 0, 'UTC')
FROM generate_series(1, 4) AS n
UNION ALL
SELECT pg_temp.m(n), pg_temp.g(1), '10000000-0000-0000-0000-000000002401'::uuid,
  make_timestamptz(2026, 8, n, 18, 0, 0, 'UTC'), make_timestamptz(2026, 8, n, 19, 0, 0, 'UTC'),
  ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
  '[{"team1Score":3,"team2Score":6}]'::jsonb, make_timestamptz(2026, 8, n, 19, 0, 0, 'UTC')
FROM generate_series(5, 6) AS n
UNION ALL
SELECT pg_temp.m(8), pg_temp.g(1), '10000000-0000-0000-0000-000000002401'::uuid,
  '2026-09-30 23:30Z', '2026-10-01 00:30Z',
  ARRAY[pg_temp.p(3), pg_temp.p(4)], ARRAY[pg_temp.p(1), pg_temp.p(2)],
  '[{"team1Score":6,"team2Score":0}]'::jsonb, '2026-10-01 00:30Z';

-- Groups 2, 4, 7 and 8: one Q3 match each. Group 3: one Q1 match, then nothing.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
VALUES
  (pg_temp.m(20), pg_temp.g(2), '10000000-0000-0000-0000-000000002401', '2026-07-10 18:00Z', '2026-07-10 19:00Z',
   ARRAY[pg_temp.p(21), pg_temp.p(22)], ARRAY[pg_temp.p(23), pg_temp.p(24)], '[{"team1Score":6,"team2Score":2}]', '2026-07-10 19:00Z'),
  (pg_temp.m(30), pg_temp.g(3), '10000000-0000-0000-0000-000000002401', '2026-02-10 18:00Z', '2026-02-10 19:00Z',
   ARRAY[pg_temp.p(31), pg_temp.p(32)], ARRAY[pg_temp.p(33), pg_temp.p(34)], '[{"team1Score":6,"team2Score":2}]', '2026-02-10 19:00Z'),
  (pg_temp.m(40), pg_temp.g(4), '10000000-0000-0000-0000-000000002401', '2026-07-10 18:00Z', '2026-07-10 19:00Z',
   ARRAY[pg_temp.p(41), pg_temp.p(42)], ARRAY[pg_temp.p(43), pg_temp.p(44)], '[{"team1Score":6,"team2Score":2}]', '2026-07-10 19:00Z'),
  (pg_temp.m(70), pg_temp.g(7), '10000000-0000-0000-0000-000000002401', '2026-07-10 18:00Z', '2026-07-10 19:00Z',
   ARRAY[pg_temp.p(71), pg_temp.p(72)], ARRAY[pg_temp.p(73), pg_temp.p(74)], '[{"team1Score":6,"team2Score":2}]', '2026-07-10 19:00Z'),
  (pg_temp.m(80), pg_temp.g(8), '10000000-0000-0000-0000-000000002401', '2026-07-10 18:00Z', '2026-07-10 19:00Z',
   ARRAY[pg_temp.p(81), pg_temp.p(82)], ARRAY[pg_temp.p(83), pg_temp.p(84)], '[{"team1Score":6,"team2Score":2}]', '2026-07-10 19:00Z');

-- All but group 3 were in use during Q3: their season existed before it ended.
SELECT private.sync_group_seasons(pg_temp.g(n), '2026-08-15 12:00Z') FROM unnest(ARRAY[1, 2, 4, 7, 8]) AS n;

-- ------------------------------------------------------------
-- Grace days: the quarter is provisional
-- ------------------------------------------------------------
SELECT is(
  (SELECT closes_at FROM public.group_seasons WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 3),
  '2026-10-07 22:00Z'::timestamptz,
  'Q3 closes at local midnight seven days after it ends (Madrid, summer time)'
);

SELECT private.close_group_seasons(pg_temp.g(1), '2026-10-07 21:59:59Z');
SELECT is(
  (SELECT status FROM public.group_seasons WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 3),
  'closing',
  'a second before closure, Q3 is still closing'
);
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 0, 'nothing is snapshotted during the grace days');

-- A match recorded late, during the grace days, still counts: p1/p2 win it.
-- Points (3/2/1): p1 and p2 4W 3L = 15, p3 and p4 3W 4L = 13.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
VALUES (pg_temp.m(7), pg_temp.g(1), '10000000-0000-0000-0000-000000002401', '2026-09-25 18:00Z', '2026-10-03 10:00Z',
  ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)], '[{"team1Score":6,"team2Score":3}]', '2026-10-03 10:00Z');
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 0, 'a correction during the grace days adds no snapshot');

-- ------------------------------------------------------------
-- Closure
-- ------------------------------------------------------------
-- A closure that rolls back leaves nothing; the next read takes it again.
SAVEPOINT before_closure;
SELECT private.close_group_seasons(pg_temp.g(1), '2026-10-07 22:00Z');
ROLLBACK TO SAVEPOINT before_closure;
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 0, 'a rolled-back closure leaves no snapshot');

SELECT is(private.close_group_seasons(pg_temp.g(1), '2026-10-07 22:00Z'), 1, 'at closes_at the closure takes one snapshot');
SELECT is(
  (SELECT (status, closed_at)::text FROM public.group_seasons WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 3),
  (SELECT ('closed', '2026-10-07 22:00Z'::timestamptz)::text),
  'Q3 is closed'
);
SELECT is(
  (SELECT status FROM public.group_seasons WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 4),
  'active',
  'Q4 stays active'
);

CREATE TEMP TABLE v1 AS SELECT * FROM pg_temp.snap(pg_temp.g(1), 2026, 3, 1);
SELECT is((SELECT kind FROM v1), 'closure', 'a season closed on time is a closure, not retroactive');
SELECT is((SELECT taken_at FROM v1), '2026-10-07 22:00Z'::timestamptz, 'the snapshot is taken at closure');
SELECT is((SELECT correction_id FROM v1), NULL::uuid, 'version 1 follows no correction');
SELECT is(
  (SELECT (rule_version, projection_version)::text FROM v1),
  format('(1,%s)', private.competition_projection_version()),
  'the snapshot keeps the rule and projection versions'
);
SELECT is(
  (SELECT pg_temp.holders(awards, 'champion') FROM v1),
  jsonb_build_array(
    jsonb_build_object('playerId', pg_temp.p(1), 'rank', 1, 'points', 15),
    jsonb_build_object('playerId', pg_temp.p(2), 'rank', 1, 'points', 15)
  ),
  'an exact tie at the top gives co-champions'
);
SELECT is(
  (SELECT pg_temp.holders(awards, 'podium') FROM v1),
  jsonb_build_array(
    jsonb_build_object('playerId', pg_temp.p(1), 'rank', 1, 'points', 15),
    jsonb_build_object('playerId', pg_temp.p(2), 'rank', 1, 'points', 15),
    jsonb_build_object('playerId', pg_temp.p(3), 'rank', 3, 'points', 13),
    jsonb_build_object('playerId', pg_temp.p(4), 'rank', 3, 'points', 13)
  ),
  'tied players share their podium rank'
);
SELECT is(
  (SELECT standings -> 0 FROM v1),
  jsonb_build_object('playerId', pg_temp.p(1), 'rank', 1, 'matches', 7, 'wins', 4, 'draws', 0, 'losses', 3,
    'points', 15, 'gamesFor', 33, 'gamesAgainst', 30),
  'the final standings include the late match and leave out the boundary match'
);
SELECT is(jsonb_array_length((SELECT standings FROM v1)), 4, 'the snapshot keeps the full table');
SELECT is(
  (SELECT awards FROM v1),
  (SELECT jsonb_agg(jsonb_build_object('award', award, 'playerId', player_id, 'weekStart', week_start,
     'evidence', evidence, 'grantedAt', granted_at) ORDER BY award, player_id, week_start)
   FROM public.group_season_awards WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 3),
  'the snapshot keeps every award of the quarter, with when it was granted'
);

-- Retries, later reads and a rebuild take nothing more.
SELECT is(private.close_group_seasons(pg_temp.g(1), '2026-10-07 22:00Z'), 0, 'retrying the closure takes nothing');
SELECT is(private.close_group_seasons(pg_temp.g(1), '2026-11-20 10:00Z'), 0, 'a later read takes nothing');
SELECT public.refresh_group_projections(pg_temp.g(1));
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 1, 'a rebuild with nothing changed adds no version');
SELECT throws_ok(
  $$INSERT INTO public.group_season_snapshots (group_id, year, quarter, version, kind, rule_version,
      projection_version, standings, awards)
    SELECT group_id, year, quarter, 1, 'closure', rule_version, projection_version, '[]', '[]'
    FROM v1$$,
  '23505',
  NULL,
  'a second closure of the same quarter is impossible'
);

-- ------------------------------------------------------------
-- The next season starts at zero; Elo carries over
-- ------------------------------------------------------------
SELECT is(
  (SELECT (matches, points)::text FROM public.group_season_standings
   WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 4 AND player_id = pg_temp.p(1)),
  '(1,1)',
  'Q4 counts only Q4 matches'
);
SELECT is(
  (SELECT r.rating_before FROM public.group_rating_events AS r
   WHERE r.group_id = pg_temp.g(1) AND r.match_id = pg_temp.m(8) AND r.player_id = pg_temp.p(1)),
  (SELECT r.rating_after FROM public.group_rating_events AS r
   WHERE r.group_id = pg_temp.g(1) AND r.match_id = pg_temp.m(7) AND r.player_id = pg_temp.p(1)),
  'Elo carries over from the closed season'
);

-- ------------------------------------------------------------
-- A correction after closure adds a version
-- ------------------------------------------------------------
-- The member fixes the late match: p3/p4 won it. p3 and p4 15, p1 and p2 13.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002402';
UPDATE public.matches SET sets = '[{"team1Score":3,"team2Score":6}]' WHERE id = pg_temp.m(7);
SET LOCAL request.jwt.claim.sub = '';

SELECT is(pg_temp.snapshots(pg_temp.g(1)), 2, 'a correction to a closed quarter adds one version');
CREATE TEMP TABLE v2 AS SELECT * FROM pg_temp.snap(pg_temp.g(1), 2026, 3, 2);
SELECT is((SELECT kind FROM v2), 'correction', 'version 2 is a correction');
SELECT is(
  (SELECT correction_id FROM v2),
  (SELECT id FROM public.group_season_corrections WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 3
   ORDER BY version DESC LIMIT 1),
  'version 2 links the audit record (who, when, why, old and new podium)'
);
SELECT is(
  (SELECT changed_by FROM public.group_season_corrections WHERE id = (SELECT correction_id FROM v2)),
  '10000000-0000-0000-0000-000000002402'::uuid,
  'the linked record names who made the correction'
);
SELECT is(
  (SELECT array_agg(h ->> 'playerId' ORDER BY h ->> 'playerId') FROM v2, jsonb_array_elements(pg_temp.holders(awards, 'champion')) AS h),
  ARRAY[pg_temp.p(3)::text, pg_temp.p(4)::text],
  'version 2 holds the new champions'
);
SELECT is((SELECT taken_at FROM v2), now(), 'version 2 is taken when the correction happens');
SELECT is(
  (SELECT row(s.*)::text FROM pg_temp.snap(pg_temp.g(1), 2026, 3, 1) AS s),
  (SELECT row(v1.*)::text FROM v1),
  'version 1 stays exactly as it was taken'
);
SELECT throws_ok(
  $$UPDATE public.group_season_snapshots SET awards = '[]' WHERE group_id = pg_temp.g(1)$$,
  '55000',
  NULL,
  'snapshots cannot be rewritten, not even by the owner'
);

-- Retrying the same correction changes nothing, so it adds nothing.
UPDATE public.matches SET sets = '[{"team1Score":3,"team2Score":6}]' WHERE id = pg_temp.m(7);
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 2, 'retrying the correction adds no version');

-- ------------------------------------------------------------
-- Seasons disabled: closures pause, re-enabling takes them retroactively
-- ------------------------------------------------------------
SELECT private.close_group_seasons(pg_temp.g(2), '2026-10-08 10:00Z');
SELECT is(
  (SELECT status FROM public.group_seasons WHERE group_id = pg_temp.g(2) AND year = 2026 AND quarter = 3),
  'closed',
  'seasons keep closing while disabled'
);
SELECT is(pg_temp.snapshots(pg_temp.g(2)), 0, 'a group with seasons disabled gets no snapshot');
UPDATE public.groups SET seasons_enabled = true WHERE id = pg_temp.g(2);
SELECT is(private.close_group_seasons(pg_temp.g(2), '2026-10-20 10:00Z'), 1, 're-enabling takes the missed closure');
SELECT is(
  (SELECT (kind, taken_at)::text FROM pg_temp.snap(pg_temp.g(2), 2026, 3, 1)),
  (SELECT ('retroactive', '2026-10-20 10:00Z'::timestamptz)::text),
  'a season that closed while disabled is retroactive, dated when it was taken'
);

-- Nobody read group 7 while seasons were off, past Q3's closure. Switching
-- them on brings the seasons up to date first, so Q3 closed while off.
UPDATE public.groups SET seasons_enabled = true WHERE id = pg_temp.g(7);
SELECT private.close_group_seasons(pg_temp.g(7), '2026-10-20 10:00Z');
SELECT is(
  (SELECT kind FROM pg_temp.snap(pg_temp.g(7), 2026, 3, 1)),
  'retroactive',
  're-enabling without a read in between still labels the missed closure retroactive'
);

-- Group 8 switches seasons off after Q3's closure, before anyone read it: the
-- closure is taken first, on time.
UPDATE public.groups SET seasons_enabled = false WHERE id = pg_temp.g(8);
SELECT is(
  (SELECT array_agg(kind) FROM public.group_season_snapshots WHERE group_id = pg_temp.g(8) AND year = 2026 AND quarter = 3),
  ARRAY['closure'],
  'switching seasons off takes the closure that was due while on'
);

-- ------------------------------------------------------------
-- Backfilled and empty seasons
-- ------------------------------------------------------------
SELECT is(private.close_group_seasons(pg_temp.g(3), '2026-10-20 10:00Z'), 3, 'every closed quarter of a backfilled history is snapshotted');
SELECT is(
  (SELECT array_agg(kind ORDER BY quarter) FROM public.group_season_snapshots WHERE group_id = pg_temp.g(3)),
  ARRAY['retroactive', 'retroactive', 'retroactive'],
  'backfilled seasons are retroactive'
);
SELECT is(
  (SELECT (standings, awards)::text FROM pg_temp.snap(pg_temp.g(3), 2026, 2, 1)),
  (SELECT ('[]'::jsonb, '[]'::jsonb)::text),
  'a quarter without matches closes empty, with no champion'
);
SELECT is(
  (SELECT (jsonb_array_length(standings), pg_temp.holders(awards, 'champion'))::text FROM pg_temp.snap(pg_temp.g(3), 2026, 1, 1)),
  '(4,[])',
  'below the minimum matches there is a table but no champion'
);

-- ------------------------------------------------------------
-- A closure computed weeks late
-- ------------------------------------------------------------
SELECT private.close_group_seasons(pg_temp.g(4), '2026-11-25 10:00Z');
SELECT is(
  (SELECT (kind, taken_at)::text FROM pg_temp.snap(pg_temp.g(4), 2026, 3, 1)),
  (SELECT ('closure', '2026-11-25 10:00Z'::timestamptz)::text),
  'a closure nobody read until weeks later is still a closure'
);

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002402';
SELECT lives_ok($$SELECT public.get_group_seasons(pg_temp.g(1))$$, 'a member''s read runs the closure');
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 2, 'a member reads their group''s snapshots, and a read adds no duplicate');
SELECT throws_ok(
  $$INSERT INTO public.group_season_snapshots (group_id, year, quarter, version, kind, rule_version,
      projection_version, standings, awards)
    VALUES (pg_temp.g(1), 2026, 3, 1, 'closure', 1, 3, '[]', '[]')$$,
  '42501',
  NULL,
  'members cannot write snapshots'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002403';
SELECT is(pg_temp.snapshots(pg_temp.g(1)), 0, 'a non-member cannot read another group''s snapshots');
RESET ROLE;

-- ------------------------------------------------------------
-- Concurrency (committed data, separate connections)
-- ------------------------------------------------------------
-- Group 5: two members' reads close the same quarter at once.
-- Group 6: a correction arrives while the closure is still committing.
-- Each has one Q3 2026 match, so with today's clock Q3 is closed.
-- lock_timeout makes a race connection that waits on a lock fail instead of
-- hanging: Postgres can't detect a deadlock that goes through dblink.
CREATE FUNCTION pg_temp.local_db_connection_string() RETURNS text LANGUAGE sql
AS $function$
  SELECT format(
    'hostaddr=%s port=%s dbname=%L user=postgres password=postgres options=''-csearch_path= -clock_timeout=10s''',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  );
$function$;

-- The race fixtures are committed through dblink, outside this test's
-- transaction. Drop them before writing them too, so a run interrupted
-- before its cleanup doesn't break the next one.
CREATE FUNCTION pg_temp.drop_race_fixtures()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT $sql$
    DELETE FROM public.matches WHERE group_id IN ('20000000-0000-0000-0000-000000002405', '20000000-0000-0000-0000-000000002406');
    DELETE FROM public.groups WHERE id IN ('20000000-0000-0000-0000-000000002405', '20000000-0000-0000-0000-000000002406');
    DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000002405';
  $sql$;
$function$;

DO $setup$
BEGIN
  PERFORM extensions.dblink_connect('closure_setup', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_exec('closure_setup', pg_temp.drop_race_fixtures());
  PERFORM extensions.dblink_exec(
    'closure_setup',
    $sql$
      INSERT INTO auth.users (id, email)
      VALUES ('10000000-0000-0000-0000-000000002405', 'closure-race@example.com');
      INSERT INTO public.groups (id, name, emoji, invite_code, timezone)
      VALUES
        ('20000000-0000-0000-0000-000000002405', 'Closure race', 'R', 'CLOS05', 'Europe/Madrid'),
        ('20000000-0000-0000-0000-000000002406', 'Correction race', 'R', 'CLOS06', 'Europe/Madrid');
      INSERT INTO public.group_members (group_id, user_id, role)
      VALUES
        ('20000000-0000-0000-0000-000000002405', '10000000-0000-0000-0000-000000002405', 'member'),
        ('20000000-0000-0000-0000-000000002406', '10000000-0000-0000-0000-000000002405', 'member');
      INSERT INTO public.matches (id, group_id, date, created_at, team1, team2, sets, finished_at)
      VALUES
        ('60000000-0000-0000-0000-000000002450', '20000000-0000-0000-0000-000000002405', '2026-07-10 18:00Z', '2026-07-10 19:00Z',
         ARRAY['50000000-0000-0000-0000-000000002451', '50000000-0000-0000-0000-000000002452']::uuid[],
         ARRAY['50000000-0000-0000-0000-000000002453', '50000000-0000-0000-0000-000000002454']::uuid[],
         '[{"team1Score":6,"team2Score":2}]', '2026-07-10 19:00Z'),
        ('60000000-0000-0000-0000-000000002460', '20000000-0000-0000-0000-000000002406', '2026-07-10 18:00Z', '2026-07-10 19:00Z',
         ARRAY['50000000-0000-0000-0000-000000002461', '50000000-0000-0000-0000-000000002462']::uuid[],
         ARRAY['50000000-0000-0000-0000-000000002463', '50000000-0000-0000-0000-000000002464']::uuid[],
         '[{"team1Score":6,"team2Score":2}]', '2026-07-10 19:00Z');
    $sql$
  );
  PERFORM extensions.dblink_connect('closure_one', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_connect('closure_two', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_exec(
    connection,
    $sql$
      SET ROLE authenticated;
      SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000002405';
    $sql$
  )
  FROM unnest(ARRAY['closure_one', 'closure_two']) AS connection;
END;
$setup$;

CREATE TEMP TABLE closure_reads (ok boolean);

-- The first read keeps its transaction open for a second after closing Q3;
-- the second waits for the group lock, then finds the snapshot.
DO $race$
DECLARE
  read_held text := $query$
    WITH r AS MATERIALIZED (SELECT public.get_group_seasons('%s') AS seasons)
    SELECT r.seasons IS NOT NULL FROM r CROSS JOIN LATERAL (SELECT pg_sleep(1)) AS held
  $query$;
BEGIN
  PERFORM extensions.dblink_send_query('closure_one', format(read_held, '20000000-0000-0000-0000-000000002405'));
  PERFORM pg_sleep(0.2);
  PERFORM extensions.dblink_send_query('closure_two',
    $query$ SELECT public.get_group_seasons('20000000-0000-0000-0000-000000002405') IS NOT NULL $query$);
  INSERT INTO closure_reads SELECT r.ok FROM extensions.dblink_get_result('closure_one') AS r(ok boolean);
  PERFORM * FROM extensions.dblink_get_result('closure_one') AS r(ok boolean);
  INSERT INTO closure_reads SELECT r.ok FROM extensions.dblink_get_result('closure_two') AS r(ok boolean);
  PERFORM * FROM extensions.dblink_get_result('closure_two') AS r(ok boolean);

  -- The closure holds the lock while a member corrects the closed quarter's match.
  PERFORM extensions.dblink_send_query('closure_one', format(read_held, '20000000-0000-0000-0000-000000002406'));
  PERFORM pg_sleep(0.2);
  PERFORM extensions.dblink_send_query('closure_two',
    $query$ UPDATE public.matches SET sets = '[{"team1Score":2,"team2Score":6}]'
            WHERE id = '60000000-0000-0000-0000-000000002460' RETURNING true $query$);
  INSERT INTO closure_reads SELECT r.ok FROM extensions.dblink_get_result('closure_one') AS r(ok boolean);
  PERFORM * FROM extensions.dblink_get_result('closure_one') AS r(ok boolean);
  INSERT INTO closure_reads SELECT r.ok FROM extensions.dblink_get_result('closure_two') AS r(ok boolean);
  PERFORM * FROM extensions.dblink_get_result('closure_two') AS r(ok boolean);
END;
$race$;

SELECT is(
  (SELECT array_agg(ok) FROM closure_reads),
  ARRAY[true, true, true, true],
  'concurrent reads and a concurrent correction all succeed'
);
SELECT is(
  (SELECT count FROM extensions.dblink(
    'closure_setup',
    $sql$ SELECT count(*) FROM public.group_season_snapshots
          WHERE group_id = '20000000-0000-0000-0000-000000002405' AND year = 2026 AND quarter = 3 $sql$
  ) AS r(count bigint)),
  1::bigint,
  'two reads closing the same quarter at once commit one snapshot'
);
SELECT is(
  (SELECT array_agg(v ORDER BY v) FROM extensions.dblink(
    'closure_setup',
    $sql$ SELECT version || ':' || kind || ':' || (standings -> 0 ->> 'playerId')
          FROM public.group_season_snapshots
          WHERE group_id = '20000000-0000-0000-0000-000000002406' AND year = 2026 AND quarter = 3 $sql$
  ) AS r(v text)),
  ARRAY[
    '1:retroactive:50000000-0000-0000-0000-000000002461',
    '2:correction:50000000-0000-0000-0000-000000002463'
  ],
  'a correction racing the closure waits for it, then adds version 2'
);

DO $cleanup$
BEGIN
  PERFORM extensions.dblink_disconnect('closure_one');
  PERFORM extensions.dblink_disconnect('closure_two');
  PERFORM extensions.dblink_exec(
    'closure_setup',
    pg_temp.drop_race_fixtures()
  );
  PERFORM extensions.dblink_disconnect('closure_setup');
END;
$cleanup$;

SELECT * FROM finish();
ROLLBACK;
