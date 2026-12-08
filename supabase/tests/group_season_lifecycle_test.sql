BEGIN;

CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;

SELECT plan(80);

-- ------------------------------------------------------------
-- Fixtures: one existing group in Madrid with history, one outsider group.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000002331', 'season-admin@example.com'),
  ('10000000-0000-0000-0000-000000002332', 'season-member@example.com'),
  ('10000000-0000-0000-0000-000000002333', 'season-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000002331', 'Season group', 'S', 'SEASN1', '10000000-0000-0000-0000-000000002331'),
  ('20000000-0000-0000-0000-000000002332', 'Other group', 'O', 'SEASN2', '10000000-0000-0000-0000-000000002333');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000002331', '10000000-0000-0000-0000-000000002331', 'admin'),
  ('20000000-0000-0000-0000-000000002331', '10000000-0000-0000-0000-000000002332', 'member'),
  ('20000000-0000-0000-0000-000000002332', '10000000-0000-0000-0000-000000002333', 'admin');

CREATE FUNCTION pg_temp.team(a int, b int)
RETURNS uuid[]
LANGUAGE sql
AS $function$
  SELECT ARRAY[
    format('50000000-0000-0000-0000-%s', lpad((2330 + a)::text, 12, '0'))::uuid,
    format('50000000-0000-0000-0000-%s', lpad((2330 + b)::text, 12, '0'))::uuid
  ];
$function$;

CREATE FUNCTION pg_temp.seasons(p_group uuid)
RETURNS TABLE (label text, status text, backfilled boolean)
LANGUAGE sql
AS $function$
  SELECT s.year || '-Q' || s.quarter, s.status, s.backfilled_at IS NOT NULL
  FROM public.group_seasons AS s
  WHERE s.group_id = p_group
  ORDER BY s.starts_on;
$function$;

-- ------------------------------------------------------------
-- Defaults for existing groups
-- ------------------------------------------------------------
SELECT is(
  (SELECT timezone FROM public.groups WHERE id = '20000000-0000-0000-0000-000000002331'),
  'Europe/Madrid',
  'existing groups default to Europe/Madrid'
);
SELECT ok(
  (SELECT seasons_enabled FROM public.groups WHERE id = '20000000-0000-0000-0000-000000002331'),
  'existing groups have seasons enabled by default'
);

-- ------------------------------------------------------------
-- Timezone validation
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ UPDATE public.groups SET timezone = 'America/New_York' WHERE id = '20000000-0000-0000-0000-000000002332' $$,
  'an IANA zone is accepted'
);
SELECT lives_ok(
  $$ UPDATE public.groups SET timezone = 'UTC' WHERE id = '20000000-0000-0000-0000-000000002332' $$,
  'UTC is accepted'
);
SELECT throws_ok(
  $$ UPDATE public.groups SET timezone = 'CET' WHERE id = '20000000-0000-0000-0000-000000002332' $$,
  '23514', NULL, 'an abbreviation is rejected'
);
SELECT throws_ok(
  $$ UPDATE public.groups SET timezone = '+01' WHERE id = '20000000-0000-0000-0000-000000002332' $$,
  '23514', NULL, 'a POSIX offset is rejected'
);
SELECT throws_ok(
  $$ UPDATE public.groups SET timezone = 'Mars/Olympus_Mons' WHERE id = '20000000-0000-0000-0000-000000002332' $$,
  '23514', NULL, 'an unknown zone is rejected'
);
UPDATE public.groups SET timezone = 'Europe/Madrid' WHERE id = '20000000-0000-0000-0000-000000002332';

-- Admins and the service role write groups directly; validation must not
-- need privileges on private functions.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002333';
SELECT lives_ok(
  $$ UPDATE public.groups SET timezone = 'Atlantic/Canary' WHERE id = '20000000-0000-0000-0000-000000002332' $$,
  'an admin changes the group timezone directly'
);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$ INSERT INTO public.groups (id, name, emoji, invite_code) VALUES ('20000000-0000-0000-0000-000000002338', 'Service', 'S', 'SEASN8') $$,
  'the service role inserts groups'
);
RESET ROLE;
SELECT is(
  (SELECT timezone FROM public.groups WHERE id = '20000000-0000-0000-0000-000000002332'),
  'Atlantic/Canary',
  'the admin''s timezone change is saved'
);
UPDATE public.groups SET timezone = 'Europe/Madrid' WHERE id = '20000000-0000-0000-0000-000000002332';

-- ------------------------------------------------------------
-- Completion marker
-- ------------------------------------------------------------
INSERT INTO public.matches (id, group_id, team1, team2, sets, date)
VALUES ('30000000-0000-0000-0000-000000002331', '20000000-0000-0000-0000-000000002331',
        pg_temp.team(1, 2), pg_temp.team(3, 4), '[{"team1Score":6,"team2Score":3}]', '2026-11-20 20:00+01');
SELECT isnt(
  (SELECT finished_at FROM public.matches WHERE id = '30000000-0000-0000-0000-000000002331'),
  NULL,
  'a recording that does not mention finished_at is finished'
);

INSERT INTO public.matches (id, group_id, team1, team2, sets, date, finished_at)
VALUES ('30000000-0000-0000-0000-000000002332', '20000000-0000-0000-0000-000000002331',
        pg_temp.team(1, 2), pg_temp.team(3, 4), '[{"team1Score":0,"team2Score":0}]', '2026-11-21 20:00+01', NULL);
SELECT is(
  (SELECT finished_at FROM public.matches WHERE id = '30000000-0000-0000-0000-000000002332'),
  NULL,
  'a live match starts unfinished'
);

SELECT ok(private.has_played_set('[{"team1Score":0,"team2Score":0},{"team1Score":1,"team2Score":0}]'), 'a set with games is played');
SELECT ok(NOT private.has_played_set('[{"team1Score":0,"team2Score":0}]'), 'only 0-0 sets is not played');
SELECT ok(NOT private.has_played_set('[]'), 'no sets is not played');
SELECT ok(NOT private.has_played_set('{"team1Score":6}'), 'a non-array is not played');

SELECT ok(
  private.match_is_season_eligible(now(), pg_temp.team(1, 2), pg_temp.team(3, 4), '[{"team1Score":6,"team2Score":3}]'),
  'finished 2v2 with four players and a played set is eligible'
);
SELECT ok(
  NOT private.match_is_season_eligible(NULL, pg_temp.team(1, 2), pg_temp.team(3, 4), '[{"team1Score":6,"team2Score":3}]'),
  'an unfinished match is not eligible'
);
SELECT ok(
  NOT private.match_is_season_eligible(now(), pg_temp.team(1, 2), ARRAY[(pg_temp.team(3, 4))[1]], '[{"team1Score":6,"team2Score":3}]'),
  'a team of one is not eligible'
);
SELECT ok(
  NOT private.match_is_season_eligible(now(), pg_temp.team(1, 2), pg_temp.team(2, 4), '[{"team1Score":6,"team2Score":3}]'),
  'a repeated player is not eligible'
);
SELECT ok(
  NOT private.match_is_season_eligible(now(), pg_temp.team(1, 2), pg_temp.team(3, 4), '[{"team1Score":0,"team2Score":0}]'),
  'a void match is not eligible'
);

-- ------------------------------------------------------------
-- Quarter assignment: played time in the group's zone
-- ------------------------------------------------------------
SELECT is(private.season_quarter_start('2026-09-30 23:30+00', 'Europe/Madrid'), DATE '2026-10-01',
  '23:30 UTC on 30 September is Q4 in Madrid');
SELECT is(private.season_quarter_start('2026-09-30 23:30+00', 'UTC'), DATE '2026-07-01',
  'the same instant is Q3 in UTC');
SELECT is(private.season_quarter_start('2026-12-31 23:30+00', 'Europe/Madrid'), DATE '2027-01-01',
  'year boundary: 23:30 UTC on 31 December is next year''s Q1 in Madrid');
SELECT is(private.season_quarter_start('2026-06-30 21:59:59+00', 'Europe/Madrid'), DATE '2026-04-01',
  'summer time: 23:59:59 local on 30 June is still Q2');
SELECT is(private.season_quarter_start('2026-06-30 22:00+00', 'Europe/Madrid'), DATE '2026-07-01',
  'summer time: local midnight on 1 July is Q3');
SELECT is(private.season_quarter_start('2027-01-01 04:30+00', 'America/New_York'), DATE '2026-10-01',
  'a western zone keeps the evening of 31 December in Q4');

-- ------------------------------------------------------------
-- Backfill from the earliest eligible match
-- ------------------------------------------------------------
-- Eligible history starts in Q4 2025 (local). An older unfinished match and
-- an older invalid match must not pull the first season earlier.
INSERT INTO public.matches (group_id, team1, team2, sets, date, created_at, finished_at)
VALUES
  ('20000000-0000-0000-0000-000000002331', pg_temp.team(1, 2), pg_temp.team(3, 4),
   '[{"team1Score":6,"team2Score":4}]', '2025-09-30 22:30+00', '2026-01-15 10:00+00', '2026-01-15 10:00+00'),
  ('20000000-0000-0000-0000-000000002331', pg_temp.team(1, 2), pg_temp.team(3, 4),
   '[{"team1Score":6,"team2Score":4}]', '2025-03-01 20:00+00', '2025-03-01 22:00+00', NULL),
  ('20000000-0000-0000-0000-000000002331', pg_temp.team(1, 2), ARRAY[(pg_temp.team(3, 4))[1]],
   '[{"team1Score":6,"team2Score":4}]', '2025-01-10 20:00+00', '2025-01-10 22:00+00', '2025-01-10 22:00+00');

-- 3 April 2026, 12:00 in Madrid.
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-04-03 10:00+00');

SELECT results_eq(
  $$ SELECT * FROM pg_temp.seasons('20000000-0000-0000-0000-000000002331') $$,
  $$ VALUES ('2025-Q4', 'closed', true), ('2026-Q1', 'closing', true), ('2026-Q2', 'active', false) $$,
  'backfill starts at the quarter the first eligible match was played in (local), registration time ignored'
);

SELECT results_eq(
  $$ SELECT starts_at, ends_at, closes_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2026 AND quarter = 1 $$,
  $$ VALUES ('2025-12-31 23:00+00'::timestamptz, '2026-03-31 22:00+00'::timestamptz, '2026-04-07 22:00+00'::timestamptz) $$,
  'DST: Q1 starts at CET midnight and ends at CEST midnight; grace is 7 local days'
);

SELECT results_eq(
  $$ SELECT starts_on, ends_on, rule_version, timezone FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2026 AND quarter = 1 $$,
  $$ VALUES (DATE '2026-01-01', DATE '2026-03-31', 1::smallint, 'Europe/Madrid') $$,
  'seasons store local calendar days, the rule version and the zone'
);

-- ------------------------------------------------------------
-- Idempotence and retries
-- ------------------------------------------------------------
CREATE TEMP TABLE first_sync AS
SELECT id, year, quarter, status, updated_at FROM public.group_seasons
WHERE group_id = '20000000-0000-0000-0000-000000002331';

SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-04-03 10:00+00');
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-04-03 10:00+00');

SELECT set_eq(
  $$ SELECT id, year, quarter, status, updated_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' $$,
  $$ SELECT id, year, quarter, status, updated_at FROM first_sync $$,
  'repeating a sync changes nothing'
);

-- ------------------------------------------------------------
-- Rollover
-- ------------------------------------------------------------
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-04-07 21:59:59+00');
SELECT is(
  (SELECT status FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2026 AND quarter = 1),
  'closing',
  'the previous quarter is still provisional on its seventh grace day'
);

SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-04-07 22:00+00');
SELECT results_eq(
  $$ SELECT status, closed_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2026 AND quarter = 1 $$,
  $$ VALUES ('closed', '2026-04-07 22:00+00'::timestamptz) $$,
  'the previous quarter closes at local midnight after 7 calendar days'
);

-- 1 July 2026, 00:30 in Madrid.
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-06-30 22:30+00');
SELECT results_eq(
  $$ SELECT * FROM pg_temp.seasons('20000000-0000-0000-0000-000000002331') $$,
  $$ VALUES ('2025-Q4', 'closed', true), ('2026-Q1', 'closed', true),
            ('2026-Q2', 'closing', false), ('2026-Q3', 'active', false) $$,
  'the new quarter starts immediately while the previous one is closing'
);
SELECT is(
  (SELECT count(*) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331' AND status = 'active'),
  1::bigint,
  'exactly one active season'
);

-- Year boundary: 1 January 2027, 00:30 in Madrid. Skipped quarters are filled.
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-12-31 23:30+00');
SELECT results_eq(
  $$ SELECT * FROM pg_temp.seasons('20000000-0000-0000-0000-000000002331') WHERE label >= '2026-Q2' $$,
  $$ VALUES ('2026-Q2', 'closed', false), ('2026-Q3', 'closed', false),
            ('2026-Q4', 'closing', true), ('2027-Q1', 'active', false) $$,
  'year rollover fills every quarter missed since the last sync, without gaps'
);
SELECT results_eq(
  $$ SELECT ends_at, closes_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2026 AND quarter = 4 $$,
  $$ VALUES ('2026-12-31 23:00+00'::timestamptz, '2027-01-07 23:00+00'::timestamptz) $$,
  'DST: Q4 starts at CEST midnight and ends at CET midnight'
);

-- A sync with an earlier clock (clock skew, a late retry) never reopens.
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2026-04-03 10:00+00');
SELECT results_eq(
  $$ SELECT * FROM pg_temp.seasons('20000000-0000-0000-0000-000000002331') WHERE label >= '2026-Q2' $$,
  $$ VALUES ('2026-Q2', 'closed', false), ('2026-Q3', 'closed', false),
            ('2026-Q4', 'closing', true), ('2027-Q1', 'active', false) $$,
  'statuses never move backwards'
);

-- A correction that moves a match into an earlier quarter extends history.
UPDATE public.matches SET date = '2025-08-15 19:00+00'
WHERE group_id = '20000000-0000-0000-0000-000000002331' AND date = '2025-09-30 22:30+00';
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2027-01-02 10:00+00');
SELECT is(
  (SELECT min(year || '-Q' || quarter) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331'),
  '2025-Q3',
  'an earlier eligible match adds its quarter'
);

-- ------------------------------------------------------------
-- Timezone change re-times seasons on the next sync
-- ------------------------------------------------------------
UPDATE public.groups SET timezone = 'America/New_York' WHERE id = '20000000-0000-0000-0000-000000002331';
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2027-01-02 10:00+00');
SELECT results_eq(
  $$ SELECT timezone, starts_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2027 AND quarter = 1 $$,
  $$ VALUES ('America/New_York', '2027-01-01 05:00+00'::timestamptz) $$,
  'a timezone change re-times seasons in the new zone'
);
SELECT is(
  (SELECT count(*) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331' AND status = 'active'),
  1::bigint,
  'still one active season after a timezone change'
);
UPDATE public.groups SET timezone = 'Europe/Madrid' WHERE id = '20000000-0000-0000-0000-000000002331';
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2027-01-02 10:00+00');

-- ------------------------------------------------------------
-- Table constraints (even for privileged writers)
-- ------------------------------------------------------------
SELECT throws_ok(
  $$ INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status)
     VALUES ('20000000-0000-0000-0000-000000002331', 2030, 1, '2030-01-01', '2030-03-31', 'Europe/Madrid',
             '2029-12-31 23:00+00', '2030-03-31 22:00+00', '2030-04-07 22:00+00', 1, 'active') $$,
  '23505', NULL, 'a second active season is rejected'
);
SELECT throws_ok(
  $$ INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status, closed_at)
     VALUES ('20000000-0000-0000-0000-000000002331', 2026, 2, '2026-04-01', '2026-06-30', 'Europe/Madrid',
             '2026-03-31 22:00+00', '2026-06-30 22:00+00', '2026-07-07 22:00+00', 1, 'closed', now()) $$,
  '23505', NULL, 'a duplicate quarter is rejected'
);
SELECT throws_ok(
  $$ INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status, closed_at)
     VALUES ('20000000-0000-0000-0000-000000002331', 2030, 2, '2030-04-15', '2030-07-14', 'Europe/Madrid',
             '2030-04-14 22:00+00', '2030-07-14 22:00+00', '2030-07-21 22:00+00', 1, 'closed', now()) $$,
  '23514', NULL, 'a season that is not a calendar quarter is rejected'
);
SELECT throws_ok(
  $$ INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status)
     VALUES ('20000000-0000-0000-0000-000000002331', 2030, 3, '2030-07-01', '2030-09-30', 'Europe/Madrid',
             '2030-06-30 22:00+00', '2030-09-30 22:00+00', '2030-10-07 22:00+00', 1, 'closed') $$,
  '23514', NULL, 'a closed season needs closed_at'
);
SELECT throws_ok(
  $$ INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status)
     VALUES ('20000000-0000-0000-0000-000000002331', 2030, 3, '2030-07-01', '2030-09-30', 'Europe/Madrid',
             '2030-06-30 22:00+00', '2030-09-30 22:00+00', '2030-10-07 22:00+00', 2, 'closing') $$,
  '23503', NULL, 'an unknown rule version is rejected'
);
SELECT is(
  (SELECT conname::text FROM pg_constraint WHERE conname = 'group_seasons_no_overlap'),
  'group_seasons_no_overlap',
  'overlapping seasons are excluded by constraint'
);

-- ------------------------------------------------------------
-- New groups: creator's zone, current quarter active
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002333';

CREATE TEMP TABLE created_groups AS
SELECT 'mexico' AS label, g.* FROM public.create_group('Mexico', 'M', 'America/Mexico_City') AS g;
INSERT INTO created_groups
SELECT 'invalid', g.* FROM public.create_group('Invalid', 'I', 'Nope/Zone') AS g;
INSERT INTO created_groups
SELECT 'no zone', g.* FROM public.create_group('No zone', 'Z') AS g;

RESET ROLE;

SELECT results_eq(
  $$ SELECT label, timezone, seasons_enabled FROM created_groups ORDER BY label $$,
  $$ VALUES ('invalid', 'Europe/Madrid', true), ('mexico', 'America/Mexico_City', true), ('no zone', 'Europe/Madrid', true) $$,
  'new groups take the creator''s zone, fall back to Madrid, and have seasons enabled'
);
SELECT results_eq(
  $$ SELECT s.year, s.quarter, s.status, s.backfilled_at IS NULL
     FROM public.group_seasons AS s JOIN created_groups AS g ON g.id = s.group_id
     WHERE g.label = 'mexico' $$,
  $$ SELECT extract(year FROM now() AT TIME ZONE 'America/Mexico_City')::smallint,
            extract(quarter FROM now() AT TIME ZONE 'America/Mexico_City')::smallint,
            'active', true $$,
  'a new group starts with its current quarter active'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.create_group(text, text, text, text)', 'execute')
  AND NOT has_function_privilege('anon', 'public.create_group(text, text, text, text)', 'execute'),
  'create_group is for signed-in users only'
);

-- ------------------------------------------------------------
-- RLS and privileges
-- ------------------------------------------------------------
SELECT ok(
  NOT has_function_privilege('authenticated', 'private.sync_group_seasons(uuid, timestamptz)', 'execute')
  AND NOT has_function_privilege('anon', 'private.sync_group_seasons(uuid, timestamptz)', 'execute'),
  'clients cannot run the rollover directly'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002332';

SELECT ok(
  (SELECT count(*) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331') > 0,
  'a member reads the group''s seasons'
);
SELECT is(
  (SELECT count(*) FROM public.season_rule_versions WHERE version = 1 AND grace_days = 7
     AND (win_points, draw_points, loss_points) = (3, 2, 1)),
  1::bigint,
  'members read the approved v1 rules'
);
SELECT throws_ok(
  $$ INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status)
     VALUES ('20000000-0000-0000-0000-000000002331', 2031, 1, '2031-01-01', '2031-03-31', 'Europe/Madrid',
             '2030-12-31 23:00+00', '2031-03-31 22:00+00', '2031-04-07 22:00+00', 1, 'closing') $$,
  '42501', NULL, 'members cannot insert seasons'
);
SELECT throws_ok(
  $$ UPDATE public.group_seasons SET status = 'active' WHERE group_id = '20000000-0000-0000-0000-000000002331' $$,
  '42501', NULL, 'members cannot update seasons'
);
SELECT throws_ok(
  $$ DELETE FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331' $$,
  '42501', NULL, 'members cannot delete seasons'
);
SELECT throws_ok(
  $$ UPDATE public.season_rule_versions SET grace_days = 0 $$,
  '42501', NULL, 'members cannot change the rules'
);

-- A member who is not an admin cannot opt the group out.
UPDATE public.groups SET seasons_enabled = false WHERE id = '20000000-0000-0000-0000-000000002331';
RESET ROLE;
SELECT ok(
  (SELECT seasons_enabled FROM public.groups WHERE id = '20000000-0000-0000-0000-000000002331'),
  'a non-admin member cannot disable seasons'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002333';
SELECT is(
  (SELECT count(*) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331'),
  0::bigint,
  'an outsider sees no seasons of another group'
);
SELECT throws_ok(
  $$ SELECT public.get_group_seasons('20000000-0000-0000-0000-000000002331') $$,
  'P0002', 'Group not found', 'an outsider cannot read another group''s seasons'
);
SELECT throws_ok(
  $$ SELECT public.finish_match('30000000-0000-0000-0000-000000002332') $$,
  'P0002', 'Match not found', 'an outsider cannot finish another group''s match'
);
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$ SELECT count(*) FROM public.group_seasons $$,
  '42501', NULL, 'anonymous callers cannot read seasons'
);
SELECT throws_ok(
  $$ SELECT public.get_group_seasons('20000000-0000-0000-0000-000000002331') $$,
  '42501', NULL, 'anonymous callers cannot call get_group_seasons'
);
SELECT throws_ok(
  $$ SELECT public.finish_match('30000000-0000-0000-0000-000000002332') $$,
  '42501', NULL, 'anonymous callers cannot finish matches'
);
RESET ROLE;

-- ------------------------------------------------------------
-- finish_match
-- ------------------------------------------------------------
INSERT INTO public.score_tokens (token, created_by, current_match_id, expires_at)
VALUES
  ('season-token-member', '10000000-0000-0000-0000-000000002332', '30000000-0000-0000-0000-000000002332', 'infinity'),
  ('season-token-admin', '10000000-0000-0000-0000-000000002331', '30000000-0000-0000-0000-000000002332', 'infinity');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002332';
CREATE TEMP TABLE finishes (finished_at timestamptz);
INSERT INTO finishes SELECT public.finish_match('30000000-0000-0000-0000-000000002332');
RESET ROLE;
SELECT is(
  (SELECT finished_at FROM public.matches WHERE id = '30000000-0000-0000-0000-000000002332'),
  (SELECT finished_at FROM finishes),
  'a member finishes a live match'
);
SELECT results_eq(
  $$ SELECT token, current_match_id FROM public.score_tokens WHERE token LIKE 'season-token-%' ORDER BY token $$,
  $$ VALUES ('season-token-admin', '30000000-0000-0000-0000-000000002332'::uuid), ('season-token-member', NULL::uuid) $$,
  'finishing unpoints the caller''s Shortcut token only'
);
UPDATE public.matches SET finished_at = finished_at - interval '1 hour' WHERE id = '30000000-0000-0000-0000-000000002332';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002332';
SELECT is(
  public.finish_match('30000000-0000-0000-0000-000000002332'),
  (SELECT finished_at - interval '1 hour' FROM finishes),
  'finishing again is a no-op that returns the first finish time'
);
RESET ROLE;

-- ------------------------------------------------------------
-- Opt-out and re-enable
-- ------------------------------------------------------------
CREATE TEMP TABLE before_opt_out AS
SELECT id, year, quarter, status, starts_at, ends_at FROM public.group_seasons
WHERE group_id = '20000000-0000-0000-0000-000000002331';
CREATE TEMP TABLE matches_before AS
SELECT * FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000002331';
GRANT SELECT ON before_opt_out TO authenticated;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002331';
UPDATE public.groups SET seasons_enabled = false WHERE id = '20000000-0000-0000-0000-000000002331';
SELECT is(
  public.get_group_seasons('20000000-0000-0000-0000-000000002331') ->> 'seasonsEnabled',
  'false',
  'an admin disables seasons and the read contract reports it'
);
SELECT is(
  jsonb_array_length(public.get_group_seasons('20000000-0000-0000-0000-000000002331') -> 'seasons'),
  (SELECT count(*)::int FROM before_opt_out),
  'disabled seasons are still returned for clients to hide'
);
RESET ROLE;

-- Time passes while disabled: rollover continues.
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2027-04-10 10:00+00');

SELECT set_eq(
  $$ SELECT id, year, quarter, starts_at, ends_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND (year, quarter) <> (2027, 1) AND (year, quarter) <> (2027, 2) $$,
  $$ SELECT id, year, quarter, starts_at, ends_at FROM before_opt_out WHERE (year, quarter) <> (2027, 1) $$,
  'disabling deletes or rewrites no season'
);
SELECT set_eq(
  $$ SELECT * FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000002331' $$,
  $$ SELECT * FROM matches_before $$,
  'disabling leaves every match untouched'
);
SELECT results_eq(
  $$ SELECT * FROM pg_temp.seasons('20000000-0000-0000-0000-000000002331') WHERE label >= '2027-Q1' $$,
  $$ VALUES ('2027-Q1', 'closed', false), ('2027-Q2', 'active', false) $$,
  'quarters keep rolling over while seasons are disabled'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002331';
UPDATE public.groups SET seasons_enabled = true WHERE id = '20000000-0000-0000-0000-000000002331';
SELECT is(
  public.get_group_seasons('20000000-0000-0000-0000-000000002331') ->> 'seasonsEnabled',
  'true',
  'an admin re-enables seasons'
);
SELECT ok(
  (SELECT bool_and(s ->> 'id' IN (SELECT id::text FROM before_opt_out) OR (s ->> 'year', s ->> 'quarter') = ('2027', '2'))
   FROM jsonb_array_elements(public.get_group_seasons('20000000-0000-0000-0000-000000002331') -> 'seasons') AS s),
  're-enabling restores the same seasons, plus the quarter that started meanwhile'
);
SELECT is(
  (SELECT count(*) FROM jsonb_array_elements(public.get_group_seasons('20000000-0000-0000-0000-000000002331') -> 'seasons') AS s
   WHERE s ->> 'status' = 'active'),
  1::bigint,
  'the read contract shows one active season'
);
SELECT ok(
  (SELECT bool_and(s ? k)
   FROM jsonb_array_elements(public.get_group_seasons('20000000-0000-0000-0000-000000002331') -> 'seasons') AS s,
        unnest(ARRAY['id', 'year', 'quarter', 'startsOn', 'endsOn', 'timezone', 'startsAt', 'endsAt', 'closesAt',
                     'ruleVersion', 'status', 'backfilledAt', 'closedAt']) AS k),
  'every season in the read contract has the documented fields'
);
RESET ROLE;

-- ------------------------------------------------------------
-- Rule versions: a new version applies to new seasons only
-- ------------------------------------------------------------
INSERT INTO public.season_rule_versions (version, grace_days, win_points, draw_points, loss_points, approved_on, reference)
VALUES (2, 14, 3, 1, 0, '2027-06-01', 'test');
-- 2 July 2027 in Madrid: Q2 2027 (v1) is closing, Q3 2027 is new.
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2027-07-02 10:00+00');
SELECT results_eq(
  $$ SELECT year || '-Q' || quarter, rule_version, closes_at FROM public.group_seasons
     WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2027 AND quarter IN (2, 3) ORDER BY quarter $$,
  $$ VALUES ('2027-Q2', 1::smallint, '2027-07-07 22:00+00'::timestamptz),
            ('2027-Q3', 2::smallint, '2027-10-14 22:00+00'::timestamptz) $$,
  'an existing season keeps its rule version and deadline; a new season takes the latest rules'
);
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002331', '2027-07-08 10:00+00');
SELECT is(
  (SELECT status FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002331' AND year = 2027 AND quarter = 2),
  'closed',
  'a v1 season closes on its own 7-day deadline after v2 exists'
);

-- ------------------------------------------------------------
-- Concurrency: two sessions syncing one new group at once
-- ------------------------------------------------------------
-- lock_timeout makes a race connection that waits on a lock fail instead of
-- hanging: Postgres can't detect a deadlock that goes through dblink.
CREATE FUNCTION pg_temp.local_db_connection_string()
RETURNS text
LANGUAGE sql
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
    DELETE FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000002339';
    DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-000000002339';
  $sql$;
$function$;

DO $setup$
BEGIN
  PERFORM extensions.dblink_connect('season_setup', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_exec('season_setup', pg_temp.drop_race_fixtures());
  PERFORM extensions.dblink_exec(
    'season_setup',
    $sql$
      INSERT INTO public.groups (id, name, emoji, invite_code)
      VALUES ('20000000-0000-0000-0000-000000002339', 'Concurrent seasons', 'C', 'SEASN9');
      INSERT INTO public.matches (group_id, team1, team2, sets, date)
      VALUES ('20000000-0000-0000-0000-000000002339',
              ARRAY['50000000-0000-0000-0000-000000002331', '50000000-0000-0000-0000-000000002332']::uuid[],
              ARRAY['50000000-0000-0000-0000-000000002333', '50000000-0000-0000-0000-000000002334']::uuid[],
              '[{"team1Score":6,"team2Score":2}]', '2025-02-01 20:00+00');
    $sql$
  );
  PERFORM extensions.dblink_connect('season_one', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_connect('season_two', pg_temp.local_db_connection_string());
END;
$setup$;

DO $race$
BEGIN
  -- The first sync holds its lock for a second; the second must wait, then
  -- find everything in place.
  PERFORM extensions.dblink_send_query(
    'season_one',
    $query$
      SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002339', '2026-11-30 12:00+00'), pg_sleep(1)
    $query$
  );
  PERFORM pg_sleep(0.2);
  PERFORM extensions.dblink_send_query(
    'season_two',
    $query$ SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000002339', '2026-11-30 12:00+00') $query$
  );
  PERFORM * FROM extensions.dblink_get_result('season_one') AS r(a text, b text);
  PERFORM * FROM extensions.dblink_get_result('season_one') AS r(a text, b text);
  PERFORM * FROM extensions.dblink_get_result('season_two') AS r(a text);
  PERFORM * FROM extensions.dblink_get_result('season_two') AS r(a text);
END;
$race$;

SELECT is(
  (SELECT count FROM extensions.dblink(
    'season_setup',
    $sql$ SELECT count(*) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002339' $sql$
  ) AS r(count bigint)),
  8::bigint,
  'concurrent syncs create each quarter once (2025-Q1 to 2026-Q4)'
);
SELECT is(
  (SELECT count FROM extensions.dblink(
    'season_setup',
    $sql$ SELECT count(*) FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000002339' AND status = 'active' $sql$
  ) AS r(count bigint)),
  1::bigint,
  'concurrent syncs leave one active season'
);

DO $cleanup$
BEGIN
  PERFORM extensions.dblink_disconnect('season_one');
  PERFORM extensions.dblink_disconnect('season_two');
  PERFORM extensions.dblink_exec(
    'season_setup',
    pg_temp.drop_race_fixtures()
  );
  PERFORM extensions.dblink_disconnect('season_setup');
END;
$cleanup$;

SELECT * FROM finish();
ROLLBACK;
