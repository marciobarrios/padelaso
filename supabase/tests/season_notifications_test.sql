BEGIN;

SELECT plan(23);

-- MAR-822: seasons close without anyone reading them, and their players hear
-- once that one closes soon, how it ended, and that someone overtook them.

-- Accounts 1–5 each have a player. Account 6 is a member without one, and
-- player 6 has no account.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000082200' || n)::uuid, 'season-' || n || '@example.com'
FROM generate_series(1, 6) AS n;
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000822', 'Season', 'S', 'SEA822', '10000000-0000-0000-0000-000000822001');
INSERT INTO public.group_members (group_id, user_id)
SELECT '20000000-0000-0000-0000-000000000822', ('10000000-0000-0000-0000-00000082200' || n)::uuid
FROM generate_series(1, 6) AS n;
INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
SELECT ('50000000-0000-0000-0000-00000082200' || n)::uuid, 'P' || n, 'P', '20000000-0000-0000-0000-000000000822',
  CASE WHEN n <= 5 THEN ('10000000-0000-0000-0000-00000082200' || n)::uuid END, '10000000-0000-0000-0000-000000822001'
FROM generate_series(1, 6) AS n;

CREATE FUNCTION pg_temp.p(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('50000000-0000-0000-0000-00000082200' || p_n)::uuid $$;
CREATE FUNCTION pg_temp.m(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('60000000-0000-0000-0000-00000082200' || p_n)::uuid $$;
-- Account p_by records that a and b beat c and d.
CREATE FUNCTION pg_temp.record(p_n int, p_by int, a int, b int, c int, d int) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000082200' || p_by, 'role', 'authenticated')::text, true);
  INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id)
  VALUES (pg_temp.m(p_n), ARRAY[pg_temp.p(a), pg_temp.p(b)], ARRAY[pg_temp.p(c), pg_temp.p(d)],
    '[{"team1Score": 6, "team2Score": 0}]', ('10000000-0000-0000-0000-00000082200' || p_by)::uuid,
    '20000000-0000-0000-0000-000000000822');
$$;
CREATE FUNCTION pg_temp.wait() RETURNS void
LANGUAGE sql AS $$ UPDATE private.season_changes SET changed_at = changed_at - interval '2 minutes' $$;
-- A minute's run: who is told what, as «account:kind:place:names». Empties the queue.
CREATE FUNCTION pg_temp.told() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_told text;
BEGIN
  PERFORM private.queue_season_closing_notifications();
  PERFORM private.queue_season_overtaken_notifications();
  SELECT string_agg(concat_ws(':', right(q.user_id::text, 1), substr(q.kind, 8), c ->> 'rank',
    (SELECT string_agg(n, '+') FROM jsonb_array_elements_text(c -> 'players') AS n)), ' ' ORDER BY q.user_id)
  INTO v_told
  FROM private.notification_queue AS q
  CROSS JOIN LATERAL private.notification_content(q.group_id, q.user_id, q.kind, q.subject_id, q.details) AS c
  WHERE q.kind LIKE 'season_%' AND q.group_id = '20000000-0000-0000-0000-000000000822' AND c IS NOT NULL;
  DELETE FROM private.notification_queue;
  RETURN v_told;
END;
$$;
-- The season that has the matches, as it is p_before its closing.
CREATE FUNCTION pg_temp.closes_in(p_before interval) RETURNS void
LANGUAGE sql AS $$
  UPDATE public.group_seasons
  SET starts_at = now() + p_before - interval '97 days', ends_at = now() + p_before - interval '7 days',
      closes_at = now() + p_before
  WHERE group_id = '20000000-0000-0000-0000-000000000822'
    AND (year, quarter) IN (SELECT s.year, s.quarter FROM public.group_season_standings AS s
      WHERE s.group_id = '20000000-0000-0000-0000-000000000822');
$$;

DELETE FROM private.season_changes;
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000000822');

-- ------------------------------------------------------------
-- Someone overtook you
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.record(1, 1, 1, 2, 3, 4);
RESET ROLE;
SELECT pg_temp.wait();
SELECT is(pg_temp.told(), NULL, 'the first match of a season overtakes nobody');

SET LOCAL ROLE authenticated;
SELECT pg_temp.record(2, 1, 3, 6, 4, 5);
SELECT pg_temp.record(3, 1, 3, 6, 4, 5);
RESET ROLE;
SELECT is(pg_temp.told(), NULL, 'nobody is told while more matches may be coming');
SELECT pg_temp.wait();
SELECT is(pg_temp.told(), '2:overtaken:3:P3+P6 4:overtaken:5:P3+P6',
  'then whoever was overtaken is told once, by whom and their place, and not whoever recorded it');
SELECT is(pg_temp.told(), NULL, 'and not again');

SET LOCAL ROLE authenticated;
SELECT pg_temp.record(4, 1, 2, 4, 1, 5);
RESET ROLE;
SELECT pg_temp.wait();
SELECT pg_temp.told();
SET LOCAL ROLE authenticated;
SELECT pg_temp.record(5, 5, 6, 1, 4, 5);
RESET ROLE;
DELETE FROM public.matches WHERE id = pg_temp.m(5);
SELECT pg_temp.wait();
SELECT is(pg_temp.told(), NULL, 'a mistake corrected before it is sent tells nobody');

-- Table: P3 7, P2 and P6 6, P4 6 with fewer wins, P1 4, P5 3.
SET LOCAL ROLE authenticated;
SELECT pg_temp.record(5, 5, 1, 6, 4, 5);
RESET ROLE;
SELECT pg_temp.wait();
SELECT private.queue_season_overtaken_notifications();
CREATE FUNCTION pg_temp.still_waiting() RETURNS text
LANGUAGE sql AS $$
  SELECT string_agg(concat_ws(':', right(q.user_id::text, 1), c ->> 'rank', c ->> 'players'), ' ' ORDER BY q.user_id)
  FROM private.notification_queue AS q
  CROSS JOIN LATERAL private.notification_content(q.group_id, q.user_id, q.kind, q.subject_id, q.details) AS c
  WHERE q.kind = 'season_overtaken' AND c IS NOT NULL;
$$;
SELECT is(pg_temp.still_waiting(), '2:5:["P6", "P1", "P4"] 3:2:["P6"] 4:4:["P1"]', 'the next match tells each player passed');
UPDATE public.groups SET seasons_enabled = false WHERE id = '20000000-0000-0000-0000-000000000822';
SELECT is(pg_temp.still_waiting(), NULL, 'turning seasons off stops it');
UPDATE public.groups SET seasons_enabled = true WHERE id = '20000000-0000-0000-0000-000000000822';
DELETE FROM public.matches WHERE id = pg_temp.m(5);
SELECT is(pg_temp.still_waiting(), NULL, 'so does a correction that puts them back');
SELECT pg_temp.wait();
SELECT pg_temp.told();

-- Table: P3 7, P2 and P6 6, P4 6 with fewer wins, P1 4, P5 3.
UPDATE public.groups SET seasons_enabled = false WHERE id = '20000000-0000-0000-0000-000000000822';
SET LOCAL ROLE authenticated;
SELECT pg_temp.record(5, 5, 1, 6, 4, 5);
RESET ROLE;
SELECT pg_temp.wait();
SELECT is(pg_temp.told(), NULL, 'nobody is told in a group with seasons off');
UPDATE public.groups SET seasons_enabled = true WHERE id = '20000000-0000-0000-0000-000000000822';
INSERT INTO private.season_changes (group_id) VALUES ('20000000-0000-0000-0000-000000000822');
SELECT pg_temp.wait();
SELECT is(pg_temp.told(), NULL, 'nor, once they are on again, about what happened meanwhile');

INSERT INTO public.notification_mutes (group_id, user_id, kind) VALUES
  ('20000000-0000-0000-0000-000000000822', '10000000-0000-0000-0000-000000822002', 'season_overtaken'),
  ('20000000-0000-0000-0000-000000000822', '10000000-0000-0000-0000-000000822002', 'season_closing'),
  ('20000000-0000-0000-0000-000000000822', '10000000-0000-0000-0000-000000822003', 'season_closed');
-- Table: P6 9, P3 and P1 7, P4 7 with fewer wins, P2 6, P5 4. P5 goes up to second.
SET LOCAL ROLE authenticated;
SELECT pg_temp.record(6, 1, 5, 6, 3, 4);
SELECT pg_temp.record(7, 1, 5, 6, 3, 4);
RESET ROLE;
SELECT pg_temp.wait();
SELECT is(pg_temp.told(), '3:overtaken:3:P5 4:overtaken:4:P5', 'turning a kind off stops it');

SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT * FROM private.season_told', '42501', NULL, 'the apps cannot read what others were told');
SELECT throws_ok('SELECT * FROM private.season_changes', '42501', NULL, 'nor who changed the table');
RESET ROLE;

-- ------------------------------------------------------------
-- The season closes soon
-- ------------------------------------------------------------
SELECT pg_temp.closes_in('38 hours 1 minute');
SELECT is(pg_temp.told(), NULL, 'nobody is told before 10:00 on the day before the last one');
SELECT pg_temp.closes_in('38 hours');
SELECT is(pg_temp.told(), '1:closing:5 3:closing:3 4:closing:4 5:closing:2', 'then everyone in the table with an account is told their place, except who turned it off');
SELECT is(pg_temp.told(), NULL, 'and not again');

-- ------------------------------------------------------------
-- The season closed
-- ------------------------------------------------------------
-- Everything happened six months ago, when the season was last read.
UPDATE public.matches SET date = date - interval '6 months' WHERE group_id = '20000000-0000-0000-0000-000000000822';
DELETE FROM public.group_seasons WHERE group_id = '20000000-0000-0000-0000-000000000822';
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000000822', now() - interval '6 months');
SELECT private.close_due_seasons();
SELECT results_eq(
  $$SELECT x.kind, s.status, jsonb_array_length(x.standings)
    FROM public.group_season_snapshots AS x JOIN public.group_seasons AS s USING (group_id, year, quarter)
    WHERE x.group_id = '20000000-0000-0000-0000-000000000822' AND x.standings <> '[]'$$,
  $$VALUES ('closure', 'closed', 6)$$,
  'a season closes without anyone opening the app'
);
SELECT is(pg_temp.told(), NULL, 'nobody is told about one that closed long ago');
SELECT pg_temp.closes_in('-9 hours -59 minutes');
SELECT is(pg_temp.told(), NULL, 'nor in the middle of the night');
SELECT pg_temp.closes_in('-10 hours');
SELECT is(pg_temp.told(), '1:closed:5 2:closed:6 4:closed:4 5:closed:2', 'at 10:00 everyone in the table is told their final place, except who turned it off');
SELECT is(pg_temp.told(), NULL, 'and not again');
SELECT is(
  (SELECT private.notification_content(s.group_id, '10000000-0000-0000-0000-000000822005', 'season_closed', s.id, '{}') -> 'awards'
   FROM public.group_seasons AS s JOIN public.group_season_standings AS t USING (group_id, year, quarter)
   WHERE t.player_id = pg_temp.p(5)),
  '["podium"]'::jsonb, 'it says what they won');

DELETE FROM private.season_told;
UPDATE public.groups SET seasons_enabled = false WHERE id = '20000000-0000-0000-0000-000000000822';
SELECT pg_temp.closes_in('-10 hours');
SELECT is(pg_temp.told(), NULL, 'nobody is told with seasons off');

SELECT * FROM finish();
ROLLBACK;
