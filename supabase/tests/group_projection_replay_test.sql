BEGIN;

SELECT plan(32);

-- MAR-254: every match mutation keeps the stored projections equal to a
-- fresh replay (reconcile_group_projections reports inSync), without anyone
-- calling refresh_group_projections.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000002541', 'replay-admin@example.com'),
  ('10000000-0000-0000-0000-000000002542', 'replay-member@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000002541', 'Replay group', 'R', 'RPLY01', '10000000-0000-0000-0000-000000002541'),
  ('20000000-0000-0000-0000-000000002542', 'Bystander group', 'B', 'RPLY02', '10000000-0000-0000-0000-000000002541');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000002541', '10000000-0000-0000-0000-000000002541', 'admin'),
  ('20000000-0000-0000-0000-000000002541', '10000000-0000-0000-0000-000000002542', 'member'),
  ('20000000-0000-0000-0000-000000002542', '10000000-0000-0000-0000-000000002541', 'admin');

CREATE FUNCTION pg_temp.p(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((2540 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.m(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('60000000-0000-0000-0000-%s', lpad((2540 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.g(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('20000000-0000-0000-0000-%s', lpad((2540 + n)::text, 12, '0'))::uuid;
$function$;

CREATE FUNCTION pg_temp.in_sync(p_group uuid) RETURNS boolean LANGUAGE sql AS $function$
  SELECT (public.reconcile_group_projections(p_group) ->> 'inSync')::boolean;
$function$;

-- Everything stored for a group, as one digest.
CREATE FUNCTION pg_temp.digest(p_group uuid) RETURNS text LANGUAGE sql AS $function$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(r::text, ',' ORDER BY r.sequence, r.player_id) FROM public.group_rating_events AS r WHERE r.group_id = p_group),
    (SELECT string_agg(s::text, ',' ORDER BY s.year, s.quarter, s.player_id) FROM public.group_season_standings AS s WHERE s.group_id = p_group),
    (SELECT p::text FROM public.group_projections AS p WHERE p.group_id = p_group)
  ));
$function$;

-- Physical row positions: a rewritten row gets a new one.
CREATE FUNCTION pg_temp.positions(p_group uuid, p_below integer) RETURNS text LANGUAGE sql AS $function$
  SELECT string_agg(r.ctid::text, ',' ORDER BY r.sequence, r.player_id)
  FROM public.group_rating_events AS r WHERE r.group_id = p_group AND r.sequence < p_below;
$function$;

-- Group 1 (Madrid), Q1 2026 unless noted:
--   m1 p1/p2 beat p3/p4, m2 p1/p3 draw p2/p4, m3 p3/p4 beat p1/p2,
--   m4 p1/p2 beat p5/p6, m5 at 23:30 UTC on 30 September (Q4 in Madrid),
--   m6 live (finished_at null), m7 p5/p6 beat p3/p4 (Q2).
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
VALUES
  (pg_temp.m(1), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-01-10 18:00Z', '2026-01-10 19:00Z',
   ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)], '[{"team1Score":6,"team2Score":3}]', '2026-01-10 19:00Z'),
  (pg_temp.m(2), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-01-17 18:00Z', '2026-01-17 19:00Z',
   ARRAY[pg_temp.p(1), pg_temp.p(3)], ARRAY[pg_temp.p(2), pg_temp.p(4)], '[{"team1Score":6,"team2Score":6}]', '2026-01-17 19:00Z'),
  (pg_temp.m(3), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-02-01 18:00Z', '2026-02-01 19:00Z',
   ARRAY[pg_temp.p(3), pg_temp.p(4)], ARRAY[pg_temp.p(1), pg_temp.p(2)], '[{"team1Score":6,"team2Score":2}]', '2026-02-01 19:00Z'),
  (pg_temp.m(4), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-02-08 18:00Z', '2026-02-08 19:00Z',
   ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(5), pg_temp.p(6)], '[{"team1Score":6,"team2Score":0}]', '2026-02-08 19:00Z'),
  (pg_temp.m(5), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-09-30 23:30Z', '2026-09-30 23:59Z',
   ARRAY[pg_temp.p(5), pg_temp.p(6)], ARRAY[pg_temp.p(1), pg_temp.p(2)], '[{"team1Score":6,"team2Score":2}]', '2026-09-30 23:59Z'),
  (pg_temp.m(6), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-02-15 18:00Z', '2026-02-15 19:00Z',
   ARRAY[pg_temp.p(1), pg_temp.p(4)], ARRAY[pg_temp.p(2), pg_temp.p(3)], '[{"team1Score":3,"team2Score":2}]', NULL),
  (pg_temp.m(7), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-04-05 18:00Z', '2026-04-05 19:00Z',
   ARRAY[pg_temp.p(5), pg_temp.p(6)], ARRAY[pg_temp.p(3), pg_temp.p(4)], '[{"team1Score":6,"team2Score":4}]', '2026-04-05 19:00Z');

-- Group 2: three matches between other players.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
SELECT pg_temp.m(20 + i), pg_temp.g(2), '10000000-0000-0000-0000-000000002541',
  timestamptz '2026-03-01 18:00Z' + make_interval(days => i),
  ARRAY[pg_temp.p(11), pg_temp.p(12)], ARRAY[pg_temp.p(13), pg_temp.p(14)],
  '[{"team1Score":6,"team2Score":4}]', timestamptz '2026-03-01 19:00Z' + make_interval(days => i)
FROM generate_series(1, 3) AS i;

-- ------------------------------------------------------------
-- Inserts
-- ------------------------------------------------------------
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'recording matches keeps the projection in sync without a refresh');
SELECT ok(pg_temp.in_sync(pg_temp.g(2)), 'every group written to is in sync');
SELECT is(
  (SELECT eligible_matches FROM public.group_projections WHERE group_id = pg_temp.g(1)),
  6,
  'the live match is not counted'
);

CREATE TEMP TABLE bystander AS SELECT pg_temp.digest(pg_temp.g(2)) AS digest;

-- A match played earlier on m1's day but recorded before it goes first.
INSERT INTO public.matches (id, group_id, created_by, date, created_at, team1, team2, sets, finished_at)
VALUES (pg_temp.m(8), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', '2026-01-10 18:00Z', '2026-01-10 18:59Z',
  ARRAY[pg_temp.p(5), pg_temp.p(6)], ARRAY[pg_temp.p(1), pg_temp.p(2)], '[{"team1Score":6,"team2Score":1}]', '2026-01-10 18:59Z');
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'a match inserted at the start of the history replays everything after it');
SELECT is(
  (SELECT DISTINCT match_id FROM public.group_rating_events WHERE group_id = pg_temp.g(1) AND sequence = 0),
  pg_temp.m(8),
  'on the same played date, the earlier recording comes first'
);

-- ------------------------------------------------------------
-- Edits
-- ------------------------------------------------------------
CREATE TEMP TABLE before_edit AS
SELECT rating_after FROM public.group_rating_events WHERE match_id = pg_temp.m(7) AND player_id = pg_temp.p(5);

UPDATE public.matches SET sets = '[{"team1Score":2,"team2Score":6}]' WHERE id = pg_temp.m(1);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'a score edit keeps the projection in sync');
SELECT isnt(
  (SELECT rating_after FROM public.group_rating_events WHERE match_id = pg_temp.m(7) AND player_id = pg_temp.p(5)),
  (SELECT rating_after FROM before_edit),
  'an early score edit moves every later rating'
);

-- Editing the latest match rewrites only that match's rows.
CREATE TEMP TABLE prefix AS SELECT pg_temp.positions(pg_temp.g(1), 6) AS positions;
UPDATE public.matches SET sets = '[{"team1Score":6,"team2Score":5}]' WHERE id = pg_temp.m(5);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'editing the latest match keeps the projection in sync');
SELECT is(
  pg_temp.positions(pg_temp.g(1), 6),
  (SELECT positions FROM prefix),
  'the replay starts at the edited match: earlier rating rows are not rewritten'
);

UPDATE public.matches SET team1 = ARRAY[pg_temp.p(1), pg_temp.p(5)], team2 = ARRAY[pg_temp.p(3), pg_temp.p(6)] WHERE id = pg_temp.m(4);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'a team change keeps the projection in sync');

-- m3 moves from Q1 to Q2: both quarters change.
UPDATE public.matches SET date = '2026-05-01 18:00Z' WHERE id = pg_temp.m(3);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'moving a match to another quarter keeps both quarters in sync');
SELECT results_eq(
  $$SELECT quarter::int, sum(matches)::int FROM public.group_season_standings
    WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter IN (1, 2) GROUP BY quarter ORDER BY quarter$$,
  $$VALUES (1, 16), (2, 8)$$,
  'the moved match leaves Q1 and counts in Q2'
);

-- ------------------------------------------------------------
-- Live scoring and finishing
-- ------------------------------------------------------------
CREATE TEMP TABLE before_live AS
SELECT pg_temp.digest(pg_temp.g(1)) AS digest, pg_temp.positions(pg_temp.g(1), 1000) AS positions;
UPDATE public.matches SET sets = '[{"team1Score":4,"team2Score":2}]' WHERE id = pg_temp.m(6);
SELECT is(
  pg_temp.digest(pg_temp.g(1)) || pg_temp.positions(pg_temp.g(1), 1000),
  (SELECT digest || positions FROM before_live),
  'scoring a live match writes nothing to the projection'
);

UPDATE public.matches SET finished_at = '2026-02-15 19:30Z' WHERE id = pg_temp.m(6);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'finishing a live match keeps the projection in sync');
SELECT is(
  (SELECT eligible_matches FROM public.group_projections WHERE group_id = pg_temp.g(1)),
  8,
  'the finished match now counts'
);

-- ------------------------------------------------------------
-- Deletes, multi-group statements, isolation
-- ------------------------------------------------------------
DELETE FROM public.matches WHERE id = pg_temp.m(2);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'deleting a match keeps the projection in sync');

SELECT is(
  pg_temp.digest(pg_temp.g(2)),
  (SELECT digest FROM bystander),
  'mutations in one group leave another group''s projection untouched'
);

UPDATE public.matches SET sets = '[{"team1Score":1,"team2Score":6}]' WHERE id IN (pg_temp.m(4), pg_temp.m(22));
SELECT ok(
  pg_temp.in_sync(pg_temp.g(1)) AND pg_temp.in_sync(pg_temp.g(2)),
  'one statement changing two groups keeps both in sync'
);

-- ------------------------------------------------------------
-- Timezone
-- ------------------------------------------------------------
UPDATE public.groups SET timezone = 'UTC' WHERE id = pg_temp.g(1);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'a timezone change replays the whole group');
SELECT results_eq(
  $$SELECT timezone, (SELECT count(*)::int FROM public.group_season_standings
    WHERE group_id = pg_temp.g(1) AND year = 2026 AND quarter = 4)
    FROM public.group_projections WHERE group_id = pg_temp.g(1)$$,
  $$VALUES ('UTC', 0)$$,
  'in UTC, the 23:30 UTC match on 30 September moves from Q4 to Q3'
);

-- ------------------------------------------------------------
-- Rollback
-- ------------------------------------------------------------
CREATE TEMP TABLE before_rollback AS SELECT pg_temp.digest(pg_temp.g(1)) AS digest;
SAVEPOINT mutation;
UPDATE public.matches SET sets = '[{"team1Score":0,"team2Score":6}]' WHERE id = pg_temp.m(1);
DELETE FROM public.matches WHERE id = pg_temp.m(7);
ROLLBACK TO SAVEPOINT mutation;
SELECT is(
  pg_temp.digest(pg_temp.g(1)),
  (SELECT digest FROM before_rollback),
  'rolling back a mutation leaves the projection as it was'
);

-- ------------------------------------------------------------
-- Self-healing: a projection that is missing or has drifted
-- ------------------------------------------------------------
DELETE FROM public.group_rating_events WHERE match_id = pg_temp.m(8);
UPDATE public.matches SET sets = '[{"team1Score":6,"team2Score":0}]' WHERE id = pg_temp.m(5);
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'a drifted earlier history makes the next mutation replay the whole group');

DELETE FROM public.group_projections WHERE group_id = pg_temp.g(2);
UPDATE public.matches SET sets = '[{"team1Score":6,"team2Score":3}]' WHERE id = pg_temp.m(23);
SELECT ok(pg_temp.in_sync(pg_temp.g(2)), 'a group without a stored projection is replayed in full');

-- ------------------------------------------------------------
-- Clients write as signed-in members
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002542';
UPDATE public.matches SET sets = '[{"team1Score":6,"team2Score":4}]' WHERE id = pg_temp.m(1);
SELECT is(
  (SELECT result FROM public.group_rating_events WHERE match_id = pg_temp.m(1) AND player_id = pg_temp.p(1)),
  'win',
  'a member''s edit through the API updates the projection they read'
);
SELECT throws_ok(
  $$SELECT public.refresh_group_projections(pg_temp.g(1))$$,
  '42501', NULL,
  'the member still cannot call a refresh directly'
);
RESET ROLE;
SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'the member''s edit leaves the projection in sync');

-- ------------------------------------------------------------
-- Deleted players (MAR-257): kept in Elo and earlier quarters, left out of
-- standings from the quarter they were deleted in, after any later replay
-- ------------------------------------------------------------
INSERT INTO public.players (id, name, emoji, group_id, created_by)
VALUES (pg_temp.p(5), 'Replay P5', 'P', pg_temp.g(1), '10000000-0000-0000-0000-000000002541');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000002541';
SELECT public.delete_player_atomic(pg_temp.p(5));
RESET ROLE;

-- A new match in the deletion quarter, and an edit to an old one.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
VALUES (pg_temp.m(9), pg_temp.g(1), '10000000-0000-0000-0000-000000002541', now() - interval '1 minute',
  ARRAY[pg_temp.p(5), pg_temp.p(6)], ARRAY[pg_temp.p(1), pg_temp.p(2)], '[{"team1Score":6,"team2Score":3}]', now());
UPDATE public.matches SET sets = '[{"team1Score":6,"team2Score":0}]' WHERE id = pg_temp.m(7);

SELECT ok(pg_temp.in_sync(pg_temp.g(1)), 'replays after a player deletion stay in sync');
SELECT is(
  (SELECT count(*)::int FROM public.group_season_standings AS s
   WHERE s.group_id = pg_temp.g(1) AND s.player_id = pg_temp.p(5)
     AND make_date(s.year, (s.quarter - 1) * 3 + 1, 1) >= date_trunc('quarter', now() AT TIME ZONE 'UTC')::date),
  0,
  'the deleted player has no standings row from the deletion quarter on'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_season_standings
   WHERE group_id = pg_temp.g(1) AND player_id = pg_temp.p(5) AND year = 2026 AND quarter = 2),
  1,
  'an earlier quarter edited after the deletion still counts the deleted player'
);
SELECT is(
  (SELECT count(*)::int FROM public.group_rating_events WHERE match_id = pg_temp.m(9) AND player_id = pg_temp.p(5)),
  1,
  'the deleted player keeps Elo rows, even for a match recorded after the deletion'
);

-- ------------------------------------------------------------
-- Group deletion
-- ------------------------------------------------------------
DELETE FROM public.matches WHERE group_id = pg_temp.g(2);
SELECT is(
  (SELECT (eligible_matches, rating_events, standings)::text FROM public.group_projections WHERE group_id = pg_temp.g(2)),
  '(0,0,0)',
  'deleting every match of a group empties its projection'
);
SELECT lives_ok(
  $$DELETE FROM public.groups WHERE id = pg_temp.g(2)$$,
  'the empty group can then be deleted, projection included'
);

SELECT * FROM finish();
ROLLBACK;
