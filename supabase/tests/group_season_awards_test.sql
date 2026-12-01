BEGIN;

SELECT plan(28);

-- MAR-239: the projection replay keeps each quarter's awards current
-- (group_season_awards), one row per holder, never twice. A change to an
-- ended quarter's awards writes a correction record with the old and new
-- awards, even when its standings are unchanged; a holder that keeps an award
-- keeps its granted_at. A group's first awards are not a correction. Members
-- read their group's awards; nobody but the replay writes them.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000002391', 'awards-admin@example.com'),
  ('10000000-0000-0000-0000-000000002392', 'awards-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000002391', 'Awards group', 'A', 'AWRD01', '10000000-0000-0000-0000-000000002391');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000002391', '10000000-0000-0000-0000-000000002391', 'admin');

CREATE FUNCTION pg_temp.p(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((2390 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('60000000-0000-0000-0000-%s', lpad((2390 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.g() RETURNS uuid LANGUAGE sql AS $function$
  SELECT '20000000-0000-0000-0000-000000002391'::uuid;
$function$;

-- (award, player, week) of Q1 2026, in a stable order.
CREATE FUNCTION pg_temp.q1() RETURNS TABLE (award text, player uuid, week date) LANGUAGE sql AS $function$
  SELECT award, player_id, week_start FROM public.group_season_awards
  WHERE group_id = pg_temp.g() AND year = 2026 AND quarter = 1
  ORDER BY award, player_id, week_start;
$function$;

CREATE FUNCTION pg_temp.evidence(p_award text, p_player uuid) RETURNS jsonb LANGUAGE sql AS $function$
  SELECT evidence FROM public.group_season_awards
  WHERE group_id = pg_temp.g() AND year = 2026 AND quarter = 1 AND award = p_award AND player_id = p_player;
$function$;

CREATE FUNCTION pg_temp.corrections() RETURNS integer LANGUAGE sql AS $function$
  SELECT count(*)::int FROM public.group_season_corrections WHERE group_id = pg_temp.g();
$function$;

-- Q1 2026 (Madrid, long closed): p1/p2 beat p3/p4 six times, Monday 5 to
-- Saturday 10 January, one match a day.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
SELECT pg_temp.m(i), pg_temp.g(), '10000000-0000-0000-0000-000000002391',
  timestamptz '2026-01-05 18:00Z' + (i - 1) * interval '1 day', timestamptz '2026-01-05 19:00Z' + (i - 1) * interval '1 day',
  ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)], '[{"team1Score":6,"team2Score":3}]',
  timestamptz '2026-01-05 19:00Z' + (i - 1) * interval '1 day'
FROM generate_series(1, 6) AS i;

-- ------------------------------------------------------------
-- The awards of a quarter
-- ------------------------------------------------------------
SELECT results_eq(
  'SELECT * FROM pg_temp.q1()',
  $$VALUES
    ('champion', pg_temp.p(1), NULL::date), ('champion', pg_temp.p(2), NULL),
    ('dream_team', pg_temp.p(1), NULL), ('dream_team', pg_temp.p(2), NULL),
    ('most_matches', pg_temp.p(1), NULL), ('most_matches', pg_temp.p(2), NULL),
    ('most_matches', pg_temp.p(3), NULL), ('most_matches', pg_temp.p(4), NULL),
    ('on_fire', pg_temp.p(1), NULL), ('on_fire', pg_temp.p(2), NULL),
    ('podium', pg_temp.p(1), NULL), ('podium', pg_temp.p(2), NULL),
    ('podium', pg_temp.p(3), NULL), ('podium', pg_temp.p(4), NULL),
    ('unbeaten_week', pg_temp.p(1), '2026-01-05'), ('unbeaten_week', pg_temp.p(2), '2026-01-05')$$,
  'co-champions, the podium, most matches, on fire, dream team and unbeaten week; no award below its minimum'
);
SELECT is(
  pg_temp.evidence('champion', pg_temp.p(1)),
  '{"rank": 1, "points": 18, "matches": 6}'::jsonb,
  'the champion''s evidence is their rank, points and matches'
);
SELECT is(
  pg_temp.evidence('on_fire', pg_temp.p(1)),
  jsonb_build_object('streak', 6, 'fromMatchId', pg_temp.m(1), 'toMatchId', pg_temp.m(6)),
  'on fire records the streak and its first and last match'
);
SELECT is(
  pg_temp.evidence('dream_team', pg_temp.p(2)),
  jsonb_build_object('partners', jsonb_build_array(
    jsonb_build_object('partnerId', pg_temp.p(1), 'matches', 6, 'wins', 6, 'draws', 0, 'losses', 0, 'gameDifference', 18))),
  'dream team records the partner and the pair''s record'
);
SELECT is(
  pg_temp.evidence('podium', pg_temp.p(3)),
  '{"rank": 3, "points": 6, "matches": 6}'::jsonb,
  'a podium place records its rank'
);
SELECT is(
  (SELECT awards FROM public.group_projections WHERE group_id = pg_temp.g()),
  16,
  'the projection state counts the award rows'
);
SELECT is(pg_temp.corrections(), 0, 'a group''s first awards are not a correction');
SELECT ok(
  (public.reconcile_group_projections(pg_temp.g()) ->> 'inSync')::boolean,
  'reconcile finds the stored awards equal to a fresh computation'
);

-- ------------------------------------------------------------
-- No duplicate grants
-- ------------------------------------------------------------
CREATE TEMP TABLE before_retry AS
SELECT md5(string_agg(a::text, ',' ORDER BY a.year, a.quarter, a.award, a.player_id, a.week_start)) AS digest
FROM public.group_season_awards AS a WHERE a.group_id = pg_temp.g();

SELECT public.refresh_group_projections(pg_temp.g());
SELECT public.refresh_group_projections(pg_temp.g());
SELECT is(
  (SELECT md5(string_agg(a::text, ',' ORDER BY a.year, a.quarter, a.award, a.player_id, a.week_start))
   FROM public.group_season_awards AS a WHERE a.group_id = pg_temp.g()),
  (SELECT digest FROM before_retry),
  'refreshing again writes identical awards: nothing granted twice'
);
SELECT throws_ok(
  $$INSERT INTO public.group_season_awards (group_id, year, quarter, award, player_id, evidence, projection_version)
    VALUES (pg_temp.g(), 2026, 1, 'champion', pg_temp.p(1), '{}', 2)$$,
  '23505',
  NULL,
  'a second grant of the same award to the same player in the same quarter is impossible'
);

-- ------------------------------------------------------------
-- Corrections that leave the standings as they were
-- ------------------------------------------------------------
-- An earlier first grant, to see it kept.
UPDATE public.group_season_awards SET granted_at = '2026-04-08 00:00Z' WHERE group_id = pg_temp.g();

-- m6 moves to Monday 12 January: the same table and the same holders; the
-- first week now has five matches.
UPDATE public.matches SET date = '2026-01-12 18:00Z' WHERE id = pg_temp.m(6);

SELECT is(pg_temp.corrections(), 0, 'a change to the evidence alone writes no record');
SELECT is(pg_temp.evidence('unbeaten_week', pg_temp.p(1)), '{"matches": 5}'::jsonb, 'but the evidence follows it');
SELECT is(
  (SELECT count(DISTINCT granted_at)::int FROM public.group_season_awards WHERE group_id = pg_temp.g()),
  1,
  'awards that stay keep their first grant time'
);
SELECT is(
  (SELECT granted_at FROM public.group_season_awards WHERE group_id = pg_temp.g() AND award = 'champion' AND player_id = pg_temp.p(1)),
  '2026-04-08 00:00Z'::timestamptz,
  'the champion was granted when it was first computed'
);

-- m5 and m4 move into the week of 12 January too: still the same table, but
-- p1 and p2 now have a second unbeaten week.
UPDATE public.matches SET date = '2026-01-13 18:00Z' WHERE id = pg_temp.m(5);
UPDATE public.matches SET date = '2026-01-14 18:00Z' WHERE id = pg_temp.m(4);

SELECT is(pg_temp.corrections(), 1, 'a change to an ended quarter''s award holders writes a record, even with the same standings');
CREATE TEMP TABLE c1 AS SELECT * FROM public.group_season_corrections WHERE group_id = pg_temp.g() AND version = 1;
SELECT is((SELECT old_champions = new_champions AND old_podium = new_podium FROM c1), true, 'the standings in the record are unchanged');
SELECT is(
  (SELECT count(*)::int FROM c1, jsonb_array_elements(old_awards) AS e WHERE e ->> 'award' = 'unbeaten_week'),
  2,
  'the record holds the old awards'
);
SELECT is(
  (SELECT jsonb_agg(e ->> 'weekStart' ORDER BY e ->> 'weekStart') FROM c1, jsonb_array_elements(new_awards) AS e
   WHERE e ->> 'award' = 'unbeaten_week' AND e ->> 'playerId' = pg_temp.p(1)::text),
  '["2026-01-05", "2026-01-12"]'::jsonb,
  'and the new ones'
);

-- ------------------------------------------------------------
-- A correction that moves an award
-- ------------------------------------------------------------
-- p3/p4 won m1 after all: p1/p2's streak is now m2 to m4 (m2, m3, m6, m5,
-- m4 by date), and nobody is unbeaten in the week of 5 January.
UPDATE public.matches SET sets = '[{"team1Score":3,"team2Score":6}]' WHERE id = pg_temp.m(1);
SELECT is(pg_temp.corrections(), 2, 'a result change writes the next version');
SELECT is(
  pg_temp.evidence('on_fire', pg_temp.p(1)),
  jsonb_build_object('streak', 5, 'fromMatchId', pg_temp.m(2), 'toMatchId', pg_temp.m(4)),
  'on fire follows the corrected result'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_season_awards
   WHERE group_id = pg_temp.g() AND award = 'unbeaten_week' AND week_start = '2026-01-05'),
  0,
  'an unbeaten week that is no longer unbeaten is withdrawn'
);
SELECT ok(
  (public.reconcile_group_projections(pg_temp.g()) ->> 'inSync')::boolean,
  'the awards still equal a fresh computation'
);

-- A match in the current quarter updates its awards and is not a correction.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(10), pg_temp.g(), '10000000-0000-0000-0000-000000002391', now(),
  ARRAY[pg_temp.p(1), pg_temp.p(3)], ARRAY[pg_temp.p(2), pg_temp.p(4)], '[{"team1Score":6,"team2Score":1}]', now());
SELECT is(
  (SELECT count(*)::int FROM public.group_season_awards
   WHERE group_id = pg_temp.g() AND award = 'most_matches'
     AND private.quarter_first_day(year, quarter) = private.season_quarter_start(now(), 'Europe/Madrid')),
  4,
  'the current quarter has its awards'
);
SELECT is(pg_temp.corrections(), 2, 'a match in the current quarter writes no record');

-- Two tied best pairs sharing a player, in the current quarter: p1/p5 and
-- p1/p8 each win 5 of 5 by the same games. p1 holds Dream Team once.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
SELECT pg_temp.m(20 + i), pg_temp.g(), '10000000-0000-0000-0000-000000002391', now() - i * interval '1 minute',
  CASE WHEN i <= 5 THEN ARRAY[pg_temp.p(1), pg_temp.p(5)] ELSE ARRAY[pg_temp.p(1), pg_temp.p(8)] END,
  CASE WHEN i <= 5 THEN ARRAY[pg_temp.p(6), pg_temp.p(7)] ELSE ARRAY[pg_temp.p(9), pg_temp.p(10)] END,
  '[{"team1Score":6,"team2Score":0}]', now()
FROM generate_series(1, 10) AS i;
SELECT is(
  (SELECT jsonb_agg(e -> 'partnerId' ORDER BY e ->> 'partnerId') FROM public.group_season_awards,
     jsonb_array_elements(evidence -> 'partners') AS e
   WHERE group_id = pg_temp.g() AND award = 'dream_team' AND player_id = pg_temp.p(1)
     AND private.quarter_first_day(year, quarter) = private.season_quarter_start(now(), 'Europe/Madrid')),
  jsonb_build_array(pg_temp.p(5), pg_temp.p(8)),
  'a player in two tied best pairs holds Dream Team once, with both partners'
);

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002391';
SELECT ok(
  (SELECT count(*) FROM public.group_season_awards WHERE group_id = pg_temp.g()) > 0,
  'a member reads their group''s awards'
);
SELECT throws_ok(
  $$INSERT INTO public.group_season_awards (group_id, year, quarter, award, player_id, evidence, projection_version)
    VALUES (pg_temp.g(), 2026, 1, 'most_matches', pg_temp.p(9), '{}', 2)$$,
  '42501',
  NULL,
  'members cannot grant awards'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002392';
SELECT is(
  (SELECT count(*)::int FROM public.group_season_awards WHERE group_id = pg_temp.g()),
  0,
  'a non-member cannot read another group''s awards'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
