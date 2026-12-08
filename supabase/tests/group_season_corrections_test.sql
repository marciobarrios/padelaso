BEGIN;

SELECT plan(33);

-- MAR-255: a change to the standings of an ended quarter writes a versioned
-- correction record (quarter, cause, matches, who, when, old and new
-- champions and podium). Changes that leave the standings as they were, and
-- changes to the current quarter, write nothing. Other groups get nothing.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000002551', 'corrections-admin@example.com'),
  ('10000000-0000-0000-0000-000000002552', 'corrections-member@example.com'),
  ('10000000-0000-0000-0000-000000002553', 'corrections-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000002551', 'Corrections group', 'C', 'CORR01', '10000000-0000-0000-0000-000000002551'),
  ('20000000-0000-0000-0000-000000002552', 'Bystander group', 'B', 'CORR02', '10000000-0000-0000-0000-000000002553');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000002551', '10000000-0000-0000-0000-000000002551', 'admin'),
  ('20000000-0000-0000-0000-000000002551', '10000000-0000-0000-0000-000000002552', 'member'),
  ('20000000-0000-0000-0000-000000002552', '10000000-0000-0000-0000-000000002553', 'admin');

CREATE FUNCTION pg_temp.p(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((2550 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('60000000-0000-0000-0000-%s', lpad((2550 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.g(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('20000000-0000-0000-0000-%s', lpad((2550 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.corrections(p_group uuid) RETURNS integer LANGUAGE sql AS $function$
  SELECT count(*)::int FROM public.group_season_corrections WHERE group_id = p_group;
$function$;

-- Group 1 (Madrid), Q1 2026, long closed:
--   m1 p1/p2 beat p3/p4 6-3 3-6 6-3, m2 p1/p3 beat p2/p4 6-2.
--   Points (3/2/1): p1 6, p3 4 (+1 games), p2 4 (-1), p4 2. Champion p1.
-- Group 2: one Q1 2026 match between other players.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
VALUES
  (pg_temp.m(1), pg_temp.g(1), '10000000-0000-0000-0000-000000002551', '2026-01-10 18:00Z', '2026-01-10 19:00Z',
   ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)], '[{"team1Score":6,"team2Score":3},{"team1Score":3,"team2Score":6},{"team1Score":6,"team2Score":3}]', '2026-01-10 19:00Z'),
  (pg_temp.m(2), pg_temp.g(1), '10000000-0000-0000-0000-000000002551', '2026-01-17 18:00Z', '2026-01-17 19:00Z',
   ARRAY[pg_temp.p(1), pg_temp.p(3)], ARRAY[pg_temp.p(2), pg_temp.p(4)], '[{"team1Score":6,"team2Score":2}]', '2026-01-17 19:00Z'),
  (pg_temp.m(20), pg_temp.g(2), '10000000-0000-0000-0000-000000002553', '2026-02-01 18:00Z', '2026-02-01 19:00Z',
   ARRAY[pg_temp.p(11), pg_temp.p(12)], ARRAY[pg_temp.p(13), pg_temp.p(14)], '[{"team1Score":6,"team2Score":4}]', '2026-02-01 19:00Z');

SELECT is(pg_temp.corrections(pg_temp.g(1)), 0, 'a group''s first replay is not a correction');
SELECT is(
  (SELECT player_id FROM public.group_season_standings WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 1 AND rank = 1),
  pg_temp.p(1),
  'p1 is the Q1 2026 champion before any correction'
);

-- ------------------------------------------------------------
-- A correction that changes nothing in the standings
-- ------------------------------------------------------------
-- m1 moves a day later, still before m2: Elo replays, the table is the same.
UPDATE public.matches SET date = '2026-01-11 18:00Z' WHERE id = pg_temp.m(1);
SELECT is(pg_temp.corrections(pg_temp.g(1)), 0, 'a correction that leaves a closed quarter''s standings unchanged writes no record');

-- The same set scores in another order: the same tallies.
UPDATE public.matches SET sets = '[{"team1Score":3,"team2Score":6},{"team1Score":6,"team2Score":3},{"team1Score":6,"team2Score":3}]' WHERE id = pg_temp.m(1);
SELECT is(pg_temp.corrections(pg_temp.g(1)), 0, 'reordering sets with the same totals writes no record');

-- ------------------------------------------------------------
-- A correction that changes the champion
-- ------------------------------------------------------------
-- The member fixes m2's score: p2/p4 won it 6-2.
--   Points: p2 6, p4 4 (+1 games), p1 4 (-1), p3 2. Champion p2.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002552';
UPDATE public.matches SET sets = '[{"team1Score":2,"team2Score":6}]' WHERE id = pg_temp.m(2);
SET LOCAL request.jwt.claim.sub = '';

SELECT is(pg_temp.corrections(pg_temp.g(1)), 1, 'a correction that changes a closed quarter writes one record');

CREATE TEMP TABLE c1 AS
SELECT * FROM public.group_season_corrections WHERE group_id = pg_temp.g(1) AND version = 1;

SELECT is((SELECT (year, quarter)::text FROM c1), '(2026,1)', 'the record names the corrected quarter');
SELECT is((SELECT season_status FROM c1), 'closed', 'a long-ended quarter is recorded as closed');
SELECT is((SELECT cause FROM c1), 'match_update', 'the record says a match edit triggered it');
SELECT is((SELECT match_ids FROM c1), ARRAY[pg_temp.m(2)], 'the record names the edited match');
SELECT is((SELECT changed_by FROM c1), '10000000-0000-0000-0000-000000002552'::uuid, 'the record names who made the change');
SELECT is((SELECT corrected_at FROM c1), now(), 'the record says when');
SELECT is((SELECT old_champions FROM c1), ARRAY[pg_temp.p(1)], 'the old champion is p1');
SELECT is((SELECT new_champions FROM c1), ARRAY[pg_temp.p(2)], 'the new champion is p2');
SELECT is(
  (SELECT old_podium FROM c1),
  jsonb_build_array(
    jsonb_build_object('playerId', pg_temp.p(1), 'rank', 1, 'points', 6),
    jsonb_build_object('playerId', pg_temp.p(3), 'rank', 2, 'points', 4),
    jsonb_build_object('playerId', pg_temp.p(2), 'rank', 3, 'points', 4)
  ),
  'the old podium is recorded'
);
SELECT is(
  (SELECT new_podium FROM c1),
  jsonb_build_array(
    jsonb_build_object('playerId', pg_temp.p(2), 'rank', 1, 'points', 6),
    jsonb_build_object('playerId', pg_temp.p(4), 'rank', 2, 'points', 4),
    jsonb_build_object('playerId', pg_temp.p(1), 'rank', 3, 'points', 4)
  ),
  'the new podium is recorded'
);
SELECT is(
  (SELECT (rule_version, projection_version)::text FROM c1),
  format('(1,%s)', private.competition_projection_version()),
  'the record carries the rule and projection versions'
);

-- ------------------------------------------------------------
-- Retries, rollbacks, versions, other causes
-- ------------------------------------------------------------
UPDATE public.matches SET sets = '[{"team1Score":2,"team2Score":6}]' WHERE id = pg_temp.m(2);
SELECT is(pg_temp.corrections(pg_temp.g(1)), 1, 'retrying the same correction writes no second record');

SAVEPOINT before_rollback;
UPDATE public.matches SET sets = '[{"team1Score":6,"team2Score":0}]' WHERE id = pg_temp.m(2);
ROLLBACK TO SAVEPOINT before_rollback;
SELECT is(pg_temp.corrections(pg_temp.g(1)), 1, 'a rolled-back correction leaves no record');

DELETE FROM public.matches WHERE id = pg_temp.m(1);
SELECT results_eq(
  $$SELECT version, cause, match_ids, changed_by FROM public.group_season_corrections
    WHERE group_id = pg_temp.g(1) ORDER BY version$$,
  $$VALUES (1, 'match_update', ARRAY[pg_temp.m(2)], '10000000-0000-0000-0000-000000002552'::uuid),
           (2, 'match_delete', ARRAY[pg_temp.m(1)], NULL::uuid)$$,
  'a deleted match writes the next version; without a signed-in user, changed_by is null'
);

-- A match recorded late into the closed quarter.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(3), pg_temp.g(1), '10000000-0000-0000-0000-000000002551', '2026-03-01 18:00Z',
  ARRAY[pg_temp.p(1), pg_temp.p(4)], ARRAY[pg_temp.p(2), pg_temp.p(3)], '[{"team1Score":6,"team2Score":1}]', now());
SELECT is(
  (SELECT cause FROM public.group_season_corrections WHERE group_id = pg_temp.g(1) AND version = 3),
  'match_insert',
  'a match recorded into a closed quarter is a correction'
);

-- A match in the current quarter is not a correction.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(4), pg_temp.g(1), '10000000-0000-0000-0000-000000002551', now(),
  ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)], '[{"team1Score":6,"team2Score":1}]', now());
SELECT is(pg_temp.corrections(pg_temp.g(1)), 3, 'a match in the current quarter writes no record');

-- A refresh that changes nothing writes nothing.
SELECT public.refresh_group_projections(pg_temp.g(1));
SELECT is(pg_temp.corrections(pg_temp.g(1)), 3, 'a refresh with nothing to change writes no record');

-- A timezone change that moves a match across quarters corrects both.
-- m5 is at 23:30 UTC on 31 March: Q2 in Madrid, Q1 in UTC.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(5), pg_temp.g(1), '10000000-0000-0000-0000-000000002551', '2026-03-31 23:30Z',
  ARRAY[pg_temp.p(3), pg_temp.p(4)], ARRAY[pg_temp.p(1), pg_temp.p(2)], '[{"team1Score":6,"team2Score":1}]', '2026-04-01 00:00Z');
SELECT is(
  (SELECT cause FROM public.group_season_corrections WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 2 AND version = 1),
  'match_insert',
  'the late match corrects Madrid''s Q2'
);
UPDATE public.groups SET timezone = 'UTC' WHERE id = pg_temp.g(1);
SELECT results_eq(
  $$SELECT quarter::int, cause FROM public.group_season_corrections
    WHERE group_id = pg_temp.g(1) AND cause = 'group_timezone' ORDER BY quarter$$,
  $$VALUES (1, 'group_timezone'), (2, 'group_timezone')$$,
  'a timezone change that moves a match corrects the quarter it left and the one it entered'
);
SELECT is(pg_temp.corrections(pg_temp.g(1)), 6, 'and only those two (four records for Q1, two for Q2)');

SELECT is(pg_temp.corrections(pg_temp.g(2)), 0, 'other groups get no records');

-- ------------------------------------------------------------
-- A corrected quarter keeps its season after its match leaves (MAR-264)
-- ------------------------------------------------------------
-- Group 3 has one match, in the current quarter, so its seasons start there.
-- A match is recorded into Q2 2026, earlier than every season, then deleted
-- before anyone reads the seasons: Q2 has no matches left, but it was
-- corrected.
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES (pg_temp.g(3), 'Late group', 'L', 'CORR03', '10000000-0000-0000-0000-000000002551');
INSERT INTO public.group_members (group_id, user_id, role)
VALUES (pg_temp.g(3), '10000000-0000-0000-0000-000000002551', 'admin');
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(30), pg_temp.g(3), '10000000-0000-0000-0000-000000002551', now(),
  ARRAY[pg_temp.p(31), pg_temp.p(32)], ARRAY[pg_temp.p(33), pg_temp.p(34)], '[{"team1Score":6,"team2Score":1}]', now());
SELECT private.sync_group_seasons(pg_temp.g(3), now());

INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(31), pg_temp.g(3), '10000000-0000-0000-0000-000000002551', '2026-04-15 18:00Z',
  ARRAY[pg_temp.p(31), pg_temp.p(32)], ARRAY[pg_temp.p(33), pg_temp.p(34)], '[{"team1Score":6,"team2Score":1}]', now());
DELETE FROM public.matches WHERE id = pg_temp.m(31);
SELECT is(pg_temp.corrections(pg_temp.g(3)), 2, 'recording and deleting the late match each correct Q2 2026');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002551';
SELECT is(
  (SELECT (s ->> 'correctedAt')::timestamptz FROM jsonb_array_elements(public.get_group_seasons(pg_temp.g(3)) -> 'seasons') AS s
   WHERE (s ->> 'year')::int = 2026 AND (s ->> 'quarter')::int = 2),
  now(),
  'get_group_seasons keeps a corrected quarter with no matches left, with its correctedAt'
);
RESET ROLE;
SET LOCAL request.jwt.claim.sub = '';

-- ------------------------------------------------------------
-- Clients see when a season was corrected
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002552';
SELECT is(
  (SELECT (s ->> 'correctedAt')::timestamptz FROM jsonb_array_elements(public.get_group_seasons(pg_temp.g(1)) -> 'seasons') AS s
   WHERE (s ->> 'year')::int = 2026 AND (s ->> 'quarter')::int = 1),
  now(),
  'get_group_seasons returns when a corrected season was last corrected'
);
SELECT is(
  (SELECT count(*)::int FROM jsonb_array_elements(public.get_group_seasons(pg_temp.g(1)) -> 'seasons') AS s
   WHERE s -> 'correctedAt' = 'null'::jsonb),
  (SELECT count(*)::int - 2 FROM public.group_seasons WHERE group_id = pg_temp.g(1)),
  'seasons that were never corrected have a null correctedAt'
);

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM public.group_season_corrections),
  6,
  'a member reads their group''s corrections (four for Q1, two for Q2)'
);
SELECT throws_ok(
  $$INSERT INTO public.group_season_corrections (group_id, year, quarter, version, season_status, cause, old_champions, new_champions, old_podium, new_podium, projection_version)
    VALUES (pg_temp.g(1), 2026, 1, 99, 'closed', 'refresh', '{}', '{}', '[]', '[]', 1)$$,
  '42501',
  NULL,
  'members cannot write corrections'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002553';
SELECT is(
  (SELECT count(*)::int FROM public.group_season_corrections WHERE group_id = pg_temp.g(1)),
  0,
  'a non-member cannot read another group''s corrections'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
