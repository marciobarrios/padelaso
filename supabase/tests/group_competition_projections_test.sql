BEGIN;

SELECT plan(35);

-- ------------------------------------------------------------
-- Fixtures: a Madrid group with a hand-checkable history, a second group
-- for calibration and isolation, a member and an outsider.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000002531', 'projection-admin@example.com'),
  ('10000000-0000-0000-0000-000000002532', 'projection-member@example.com'),
  ('10000000-0000-0000-0000-000000002533', 'projection-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000002531', 'Projection group', 'P', 'PROJ01', '10000000-0000-0000-0000-000000002531'),
  ('20000000-0000-0000-0000-000000002532', 'Calibration group', 'C', 'PROJ02', '10000000-0000-0000-0000-000000002533');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531', 'admin'),
  ('20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002532', 'member'),
  ('20000000-0000-0000-0000-000000002532', '10000000-0000-0000-0000-000000002533', 'admin');

CREATE FUNCTION pg_temp.p(n int)
RETURNS uuid
LANGUAGE sql
AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((2530 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.m(n int)
RETURNS uuid
LANGUAGE sql
AS $function$
  SELECT format('60000000-0000-0000-0000-%s', lpad((2530 + n)::text, 12, '0'))::uuid;
$function$;

-- Q1 2026: m1 p1/p2 beat p3/p4; m2 (same date, recorded later) a draw;
-- m6 p3/p4 beat p1/p2; m7 p1/p2 beat p5/p6. m3 is live, m4 is 0-0.
-- m5 is at 23:30 UTC on 30 September: Q4 in Madrid.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
VALUES
  (pg_temp.m(1), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-01-10 18:00Z', '2026-01-10 19:00:00.000001Z', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
   '[{"team1Score":6,"team2Score":3}]', '2026-01-10 19:00Z'),
  (pg_temp.m(2), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-01-10 18:00Z', '2026-01-10 19:00:00.000002Z', ARRAY[pg_temp.p(1), pg_temp.p(3)], ARRAY[pg_temp.p(2), pg_temp.p(4)],
   '[{"team1Score":6,"team2Score":6}]', '2026-01-10 19:00Z'),
  (pg_temp.m(3), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-01-11 18:00Z', '2026-01-11 19:00Z', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(5), pg_temp.p(6)],
   '[{"team1Score":6,"team2Score":0}]', NULL),
  (pg_temp.m(4), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-01-12 18:00Z', '2026-01-12 19:00Z', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(5), pg_temp.p(6)],
   '[{"team1Score":0,"team2Score":0}]', '2026-01-12 19:00Z'),
  (pg_temp.m(5), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-09-30 23:30Z', '2026-09-30 23:59Z', ARRAY[pg_temp.p(5), pg_temp.p(6)], ARRAY[pg_temp.p(1), pg_temp.p(2)],
   '[{"team1Score":6,"team2Score":2}]', '2026-09-30 23:59Z'),
  (pg_temp.m(6), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-02-01 18:00Z', '2026-02-01 19:00Z', ARRAY[pg_temp.p(3), pg_temp.p(4)], ARRAY[pg_temp.p(1), pg_temp.p(2)],
   '[{"team1Score":6,"team2Score":3}]', '2026-02-01 19:00Z'),
  (pg_temp.m(7), '20000000-0000-0000-0000-000000002531', '10000000-0000-0000-0000-000000002531',
   '2026-02-02 18:00Z', '2026-02-02 19:00Z', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(5), pg_temp.p(6)],
   '[{"team1Score":6,"team2Score":0}]', '2026-02-02 19:00Z');

-- Calibration group: the same four players play eleven matches.
INSERT INTO public.matches (group_id, created_by, date, team1, team2, sets, finished_at)
SELECT '20000000-0000-0000-0000-000000002532', '10000000-0000-0000-0000-000000002533',
  timestamptz '2026-03-01 18:00Z' + make_interval(days => i),
  ARRAY[pg_temp.p(11), pg_temp.p(12)], ARRAY[pg_temp.p(13), pg_temp.p(14)],
  '[{"team1Score":6,"team2Score":4}]', timestamptz '2026-03-01 19:00Z' + make_interval(days => i)
FROM generate_series(1, 11) AS i;

CREATE TEMP TABLE match_snapshot AS
SELECT md5(string_agg(m::text, ',' ORDER BY m.id)) AS digest FROM public.matches AS m
WHERE m.group_id IN ('20000000-0000-0000-0000-000000002531', '20000000-0000-0000-0000-000000002532');

-- ------------------------------------------------------------
-- Replay
-- ------------------------------------------------------------
SELECT is(
  public.refresh_group_projections('20000000-0000-0000-0000-000000002531') ->> 'eligibleMatches',
  '5',
  'only finished 2v2 matches with a played set are replayed'
);
SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000002532');

SELECT results_eq(
  $$SELECT player_id, rating_after, k, expected, provisional, match_number, sequence
    FROM public.group_rating_events WHERE match_id = pg_temp.m(1) ORDER BY team, player_id$$,
  $$VALUES (pg_temp.p(1), 1532::float8, 64::smallint, 0.5::float8, true, 1, 0),
           (pg_temp.p(2), 1532::float8, 64::smallint, 0.5::float8, true, 1, 0),
           (pg_temp.p(3), 1468::float8, 64::smallint, 0.5::float8, true, 1, 0),
           (pg_temp.p(4), 1468::float8, 64::smallint, 0.5::float8, true, 1, 0)$$,
  'first match: everyone starts at 1500 and moves by K=64 x 0.5'
);
SELECT results_eq(
  $$SELECT DISTINCT result, actual, rating_after - rating_before, sequence
    FROM public.group_rating_events WHERE match_id = pg_temp.m(2)$$,
  $$VALUES ('draw', 0.5::numeric, 0::float8, 1)$$,
  'same played date: the later recording comes second; an even draw moves nobody'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_rating_events WHERE match_id IN (pg_temp.m(3), pg_temp.m(4))),
  0,
  'live and 0-0 matches have no rating events'
);
SELECT is(
  (SELECT array_agg(match_id ORDER BY sequence) FROM (
    SELECT DISTINCT match_id, sequence FROM public.group_rating_events
    WHERE group_id = '20000000-0000-0000-0000-000000002531') AS x),
  ARRAY[pg_temp.m(1), pg_temp.m(2), pg_temp.m(6), pg_temp.m(7), pg_temp.m(5)],
  'replay order is played date, then recording time, then id'
);
SELECT ok(
  (SELECT bool_and(r.rating_before = prev.rating_after)
   FROM public.group_rating_events AS r
   JOIN LATERAL (
     SELECT p.rating_after FROM public.group_rating_events AS p
     WHERE p.group_id = r.group_id AND p.player_id = r.player_id AND p.sequence < r.sequence
     ORDER BY p.sequence DESC LIMIT 1
   ) AS prev ON true
   WHERE r.group_id = '20000000-0000-0000-0000-000000002531'),
  'each rating starts where the player''s previous match left it'
);

SELECT results_eq(
  $$SELECT k, provisional, match_number FROM public.group_rating_events
    WHERE group_id = '20000000-0000-0000-0000-000000002532' AND player_id = pg_temp.p(11)
      AND match_number IN (10, 11) ORDER BY match_number$$,
  $$VALUES (64::smallint, true, 10), (32::smallint, false, 11)$$,
  'K is 64 for the first ten matches and 32 from the eleventh'
);

-- ------------------------------------------------------------
-- Standings
-- ------------------------------------------------------------
SELECT results_eq(
  $$SELECT player_id, rank, points, matches, wins, draws, losses, games_for - games_against
    FROM public.group_season_standings
    WHERE group_id = '20000000-0000-0000-0000-000000002531' AND year = 2026 AND quarter = 1
    ORDER BY rank, player_id$$,
  $$VALUES (pg_temp.p(1), 1, 9, 4, 2, 1, 1, 6),
           (pg_temp.p(2), 1, 9, 4, 2, 1, 1, 6),
           (pg_temp.p(3), 3, 6, 3, 1, 1, 1, 0),
           (pg_temp.p(4), 3, 6, 3, 1, 1, 1, 0),
           (pg_temp.p(5), 5, 1, 1, 0, 0, 1, -6),
           (pg_temp.p(6), 5, 1, 1, 0, 0, 1, -6)$$,
  'Q1: 3/2/1 points, ranked by points, wins, game difference; exact ties share the rank'
);
SELECT results_eq(
  $$SELECT year::int, quarter::int, player_id, rank, points FROM public.group_season_standings
    WHERE group_id = '20000000-0000-0000-0000-000000002531' AND (year, quarter) <> (2026, 1)
    ORDER BY year, quarter, rank, player_id$$,
  $$VALUES (2026, 4, pg_temp.p(5), 1, 3), (2026, 4, pg_temp.p(6), 1, 3),
           (2026, 4, pg_temp.p(1), 3, 1), (2026, 4, pg_temp.p(2), 3, 1)$$,
  'a match at 23:30 UTC on 30 September counts in Q4 in Madrid, starting from zero'
);
SELECT is(
  (SELECT array_agg(DISTINCT rule_version::int || '/' || projection_version::int)
   FROM public.group_season_standings WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  ARRAY['1/2'],
  'standings record the season rule version and the projection version'
);
SELECT results_eq(
  $$SELECT projection_version::int, timezone, eligible_matches, rating_events, standings
    FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002531'$$,
  $$VALUES (2, 'Europe/Madrid', 5, 20, 10)$$,
  'the group''s projection state records what the replay wrote'
);

-- ------------------------------------------------------------
-- Retries, reconcile, isolation, source data
-- ------------------------------------------------------------
CREATE TEMP TABLE projection_snapshot AS
SELECT
  (SELECT md5(string_agg(r::text, ',' ORDER BY r.sequence, r.player_id)) FROM public.group_rating_events AS r
   WHERE r.group_id = '20000000-0000-0000-0000-000000002531') AS events,
  (SELECT md5(string_agg(s::text, ',' ORDER BY s.year, s.quarter, s.player_id)) FROM public.group_season_standings AS s
   WHERE s.group_id = '20000000-0000-0000-0000-000000002531') AS standings,
  (SELECT md5(string_agg(r::text, ',' ORDER BY r.sequence, r.player_id)) FROM public.group_rating_events AS r
   WHERE r.group_id = '20000000-0000-0000-0000-000000002532') AS other_events,
  (SELECT refreshed_at FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002532') AS other_refreshed,
  (SELECT refreshed_at FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002531') AS refreshed_at;

SELECT ok(
  (public.reconcile_group_projections('20000000-0000-0000-0000-000000002531') ->> 'inSync')::boolean,
  'a fresh replay matches the stored projection'
);

SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000002531');
SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000002531');
SELECT is(
  (SELECT md5(string_agg(r::text, ',' ORDER BY r.sequence, r.player_id)) FROM public.group_rating_events AS r
   WHERE r.group_id = '20000000-0000-0000-0000-000000002531'),
  (SELECT events FROM projection_snapshot),
  'refreshing again writes identical rating events (nothing counted twice)'
);
SELECT is(
  (SELECT md5(string_agg(s::text, ',' ORDER BY s.year, s.quarter, s.player_id)) FROM public.group_season_standings AS s
   WHERE s.group_id = '20000000-0000-0000-0000-000000002531'),
  (SELECT standings FROM projection_snapshot),
  'refreshing again writes identical standings'
);
SELECT is(
  (SELECT md5(string_agg(r::text, ',' ORDER BY r.sequence, r.player_id)) FROM public.group_rating_events AS r
   WHERE r.group_id = '20000000-0000-0000-0000-000000002532'),
  (SELECT other_events FROM projection_snapshot),
  'refreshing one group leaves another group''s projection untouched'
);
SELECT is(
  (SELECT refreshed_at FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002532'),
  (SELECT other_refreshed FROM projection_snapshot),
  'the other group''s projection state is untouched'
);
SELECT is(
  (SELECT refreshed_at FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  (SELECT refreshed_at FROM projection_snapshot),
  'an identical replay leaves the projection state row as it was'
);
SELECT is(
  (SELECT md5(string_agg(m::text, ',' ORDER BY m.id)) FROM public.matches AS m
   WHERE m.group_id IN ('20000000-0000-0000-0000-000000002531', '20000000-0000-0000-0000-000000002532')),
  (SELECT digest FROM match_snapshot),
  'replays never change match rows'
);

DELETE FROM public.group_rating_events WHERE match_id = pg_temp.m(7) AND player_id = pg_temp.p(5);
UPDATE public.group_season_standings SET points = 99
WHERE group_id = '20000000-0000-0000-0000-000000002531' AND year = 2026 AND quarter = 4 AND player_id = pg_temp.p(1);
SELECT is(
  public.reconcile_group_projections('20000000-0000-0000-0000-000000002531')
    - 'groupId' - 'projectionVersion' - 'storedVersion' - 'eligibleMatches',
  '{"inSync": false,
    "ratingEvents": {"stored": 19, "fresh": 20, "missing": 1, "unexpected": 0},
    "standings": {"stored": 10, "fresh": 10, "missing": 1, "unexpected": 1},
    "awards": {"stored": 6, "fresh": 6, "missing": 0, "unexpected": 0}}'::jsonb,
  'reconcile reports missing and changed rows'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_rating_events WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  19,
  'reconcile writes nothing'
);
SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000002531');
SELECT ok(
  (public.reconcile_group_projections('20000000-0000-0000-0000-000000002531') ->> 'inSync')::boolean,
  'a refresh repairs the drift'
);

SELECT throws_ok(
  $$SELECT public.refresh_group_projections('20000000-0000-0000-0000-00000000ffff')$$,
  'P0002', 'Group not found',
  'refreshing an unknown group fails'
);

-- ------------------------------------------------------------
-- Authorization
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002532';

SELECT is(
  (SELECT count(*)::int FROM public.group_rating_events WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  20,
  'a member reads their group''s rating events'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_season_standings WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  10,
  'a member reads their group''s standings'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_rating_events WHERE group_id = '20000000-0000-0000-0000-000000002532'),
  0,
  'a member sees nothing of a group they are not in'
);
SELECT throws_ok(
  $$INSERT INTO public.group_season_standings (group_id, year, quarter, player_id, rank, matches, wins, draws, losses,
      points, games_for, games_against, rule_version, projection_version)
    VALUES ('20000000-0000-0000-0000-000000002531', 2026, 1, pg_temp.p(9), 1, 1, 1, 0, 0, 3, 6, 0, 1, 1)$$,
  '42501', NULL,
  'a member cannot insert standings'
);
SELECT throws_ok(
  $$UPDATE public.group_rating_events SET rating_after = 3000 WHERE group_id = '20000000-0000-0000-0000-000000002531'$$,
  '42501', NULL,
  'a member cannot update rating events'
);
SELECT throws_ok(
  $$DELETE FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002531'$$,
  '42501', NULL,
  'a member cannot delete projection state'
);
SELECT throws_ok(
  $$SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000002531')$$,
  '42501', NULL,
  'a member cannot run a refresh'
);
SELECT throws_ok(
  $$SELECT public.reconcile_group_projections('20000000-0000-0000-0000-000000002531')$$,
  '42501', NULL,
  'a member cannot run a reconcile'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002533';

SELECT is(
  (SELECT count(*)::int FROM public.group_rating_events WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  0,
  'a non-member cannot read the group''s rating events'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_season_standings WHERE group_id = '20000000-0000-0000-0000-000000002531')
  + (SELECT count(*)::int FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000002531'),
  0,
  'a non-member cannot read the group''s standings or projection state'
);

RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok(
  $$SELECT count(*) FROM public.group_rating_events$$,
  '42501', NULL,
  'anonymous users cannot read projections'
);
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$DELETE FROM public.group_season_standings WHERE group_id = '20000000-0000-0000-0000-000000002531'$$,
  '42501', NULL,
  'the service role cannot write projections directly'
);
SELECT ok(
  (public.refresh_group_projections('20000000-0000-0000-0000-000000002531') ->> 'ratingEvents') = '20',
  'the service role can run a refresh'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
