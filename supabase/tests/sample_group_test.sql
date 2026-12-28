BEGIN;

SELECT plan(25);

-- MAR-832: everyone signed in reads the sample group, nobody changes it, and
-- it stays out of group lists, assistants (OAuth tokens) and signed-out reads.

-- The real one, if this stack has it; the test makes its own.
DELETE FROM public.groups WHERE id = private.sample_group_id();

INSERT INTO auth.users (id, email)
VALUES ('10000000-0000-0000-0000-000000000832', 'sample-visitor@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code)
VALUES
  (private.sample_group_id(), 'Sample', 'P', 'SAMPL1'),
  ('20000000-0000-0000-0000-000000000832', 'Private group', 'P', 'SAMPL2');

INSERT INTO public.players (id, name, emoji, group_id)
SELECT ('50000000-0000-0000-0000-00000083' || g.n || p.n)::uuid, 'Player ' || p.n, 'P', g.id
FROM (VALUES (1, private.sample_group_id()), (2, '20000000-0000-0000-0000-000000000832'::uuid)) AS g(n, id)
CROSS JOIN generate_series(101, 104) AS p(n);

INSERT INTO public.matches (id, group_id, date, team1, team2, sets)
SELECT ('60000000-0000-0000-0000-00000000083' || g.n)::uuid, g.id, now() - interval '1 hour',
  ARRAY['50000000-0000-0000-0000-00000083' || g.n || '101', '50000000-0000-0000-0000-00000083' || g.n || '102']::uuid[],
  ARRAY['50000000-0000-0000-0000-00000083' || g.n || '103', '50000000-0000-0000-0000-00000083' || g.n || '104']::uuid[],
  '[{"team1Score": 6, "team2Score": 3}]'
FROM (VALUES (1, private.sample_group_id()), (2, '20000000-0000-0000-0000-000000000832'::uuid)) AS g(n, id);

INSERT INTO public.match_events (match_id, player_id, type)
SELECT m.id, m.team1[1], 'ace' FROM public.matches AS m WHERE m.id::text LIKE '60000000-0000-0000-0000-00000000083%';

INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type)
SELECT m.id, m.team1[1], m.team1[2], 'mvp' FROM public.matches AS m WHERE m.id::text LIKE '60000000-0000-0000-0000-00000000083%';

SELECT private.sync_group_seasons(g.id) FROM public.groups AS g WHERE g.invite_code IN ('SAMPL1', 'SAMPL2');
INSERT INTO public.group_season_challenges (group_id, year, quarter, goal)
SELECT s.group_id, s.year, s.quarter, 1 FROM public.group_seasons AS s
JOIN public.groups AS g ON g.id = s.group_id AND g.invite_code IN ('SAMPL1', 'SAMPL2');
INSERT INTO public.group_season_snapshots
  (group_id, year, quarter, version, kind, rule_version, projection_version, standings, awards)
SELECT g.id, 2025, 1, 1, 'closure', 1, 1, '[]', '[]'
FROM public.groups AS g WHERE g.invite_code IN ('SAMPL1', 'SAMPL2');

CREATE FUNCTION pg_temp.act_as(p_client_id text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '10000000-0000-0000-0000-000000000832', 'role', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$$;

-- What the caller reads of the two groups, table by table.
CREATE FUNCTION pg_temp.readable() RETURNS TABLE (name text, groups uuid[]) LANGUAGE sql AS $$
  WITH mine AS (
    SELECT 'players' AS name, group_id FROM public.players
    UNION SELECT 'matches', group_id FROM public.matches
    UNION SELECT 'match_events', m.group_id FROM public.match_events AS e JOIN public.matches AS m ON m.id = e.match_id
    UNION SELECT 'match_votes', m.group_id FROM public.match_votes AS v JOIN public.matches AS m ON m.id = v.match_id
    UNION SELECT 'group_rating_events', group_id FROM public.group_rating_events
    UNION SELECT 'group_season_standings', group_id FROM public.group_season_standings
    UNION SELECT 'group_season_awards', group_id FROM public.group_season_awards
    UNION SELECT 'group_season_snapshots', group_id FROM public.group_season_snapshots
    UNION SELECT 'group_season_challenges', group_id FROM public.group_season_challenges
    UNION SELECT 'groups', id FROM public.groups
    UNION SELECT 'group_members', group_id FROM public.group_members
  )
  SELECT name, array_agg(group_id) FROM mine GROUP BY name ORDER BY name;
$$;

-- ------------------------------------------------------------
-- Someone signed in, with no group of their own
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as();

SELECT results_eq(
  'SELECT * FROM pg_temp.readable()',
  $$ SELECT t, ARRAY['5a3b1e00-0000-4000-8000-000000000552'::uuid] FROM unnest(ARRAY[
    'group_rating_events', 'group_season_awards', 'group_season_challenges', 'group_season_snapshots',
    'group_season_standings', 'match_events', 'match_votes', 'matches', 'players']) AS t $$,
  'they read the sample and no other group, and it is not in their list of groups'
);

SELECT is(public.get_group_seasons(private.sample_group_id()) ->> 'groupId', private.sample_group_id()::text,
  'they read its seasons');
SELECT is(public.get_group_competition(private.sample_group_id()) ->> 'status', 'found',
  'they read its competition');
SELECT is(public.get_group_event_stats(private.sample_group_id()) ->> 'status', 'found',
  'they read its event stats');
SELECT is(public.get_match_detail(private.sample_group_id(), '60000000-0000-0000-0000-000000000831') ->> 'status', 'found',
  'they read a match of it');

SELECT throws_ok($$ SELECT public.get_group_seasons('20000000-0000-0000-0000-000000000832') $$, 'P0002', NULL,
  'another group''s seasons stay closed to them');
SELECT is(public.get_group_competition('20000000-0000-0000-0000-000000000832') ->> 'code', 'GROUP_NOT_FOUND',
  'another group''s competition stays closed to them');
SELECT is(public.get_group_event_stats('20000000-0000-0000-0000-000000000832') ->> 'code', 'GROUP_NOT_FOUND',
  'another group''s event stats stay closed to them');
SELECT is(
  public.get_match_detail('20000000-0000-0000-0000-000000000832', '60000000-0000-0000-0000-000000000832') ->> 'code',
  'MATCH_NOT_FOUND', 'another group''s match stays closed to them');

-- ------------------------------------------------------------
-- They change nothing
-- ------------------------------------------------------------
SELECT throws_ok($$ SELECT public.join_group_by_code('SAMPL1') $$, '23514', NULL,
  'knowing the code does not let them join');
SELECT throws_ok(
  $$ INSERT INTO public.players (name, group_id, created_by, user_id)
     VALUES ('Me', private.sample_group_id(), auth.uid(), auth.uid()) $$,
  '42501', NULL, 'they cannot add a player');
SELECT is(
  public.create_match(jsonb_build_object('groupId', private.sample_group_id(),
    'team1', jsonb_build_array('50000000-0000-0000-0000-000000831101', '50000000-0000-0000-0000-000000831102'),
    'team2', jsonb_build_array('50000000-0000-0000-0000-000000831103', '50000000-0000-0000-0000-000000831104'),
    'sets', '[{"team1Score": 6, "team2Score": 0}]'::jsonb)) ->> 'code',
  'GROUP_NOT_FOUND', 'they cannot record a match');
SELECT throws_ok(
  $$ INSERT INTO public.match_events (match_id, player_id, type, created_by)
     VALUES ('60000000-0000-0000-0000-000000000831', '50000000-0000-0000-0000-000000831101', 'ace', auth.uid()) $$,
  '42501', NULL, 'they cannot add a highlight');
SELECT throws_ok(
  $$ INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type)
     VALUES ('60000000-0000-0000-0000-000000000831', '50000000-0000-0000-0000-000000831103',
       '50000000-0000-0000-0000-000000831101', 'mvp') $$,
  '42501', NULL, 'they cannot vote');
SELECT throws_ok(
  $$ INSERT INTO public.scheduled_matches (group_id, starts_at, created_by)
     VALUES (private.sample_group_id(), now() + interval '1 day', auth.uid()) $$,
  '42501', NULL, 'they cannot schedule a match');
SELECT throws_ok(
  $$ SELECT public.create_player_invite('50000000-0000-0000-0000-000000831101') $$,
  'P0002', NULL, 'they cannot invite anyone');

-- Updates and deletes match no rows.
UPDATE public.players SET user_id = auth.uid() WHERE group_id = private.sample_group_id();
UPDATE public.matches SET sets = '[]' WHERE group_id = private.sample_group_id();
DELETE FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-000000000831';
DELETE FROM public.match_votes WHERE match_id = '60000000-0000-0000-0000-000000000831';
DELETE FROM public.matches WHERE group_id = private.sample_group_id();
RESET ROLE;
SELECT results_eq(
  $$ SELECT (SELECT count(*) FROM public.players WHERE group_id = private.sample_group_id() AND user_id IS NULL),
       (SELECT count(*) FROM public.matches WHERE group_id = private.sample_group_id() AND sets <> '[]'),
       (SELECT count(*) FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-000000000831'),
       (SELECT count(*) FROM public.match_votes WHERE match_id = '60000000-0000-0000-0000-000000000831') $$,
  $$ VALUES (4::bigint, 1::bigint, 1::bigint, 1::bigint) $$,
  'they cannot claim a player, or edit or delete a match, highlight or vote'
);

SELECT throws_ok(
  $$ INSERT INTO public.group_members (group_id, user_id, role)
     VALUES (private.sample_group_id(), '10000000-0000-0000-0000-000000000832', 'admin') $$,
  '23514', NULL, 'not even the server can add a member');

-- ------------------------------------------------------------
-- Assistants and signed-out callers
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('mcp-client');
SELECT is_empty('SELECT * FROM pg_temp.readable()', 'an OAuth token reads nothing of it');
SELECT is(
  ARRAY[public.get_group_competition(private.sample_group_id()) ->> 'code',
    public.get_group_event_stats(private.sample_group_id()) ->> 'code',
    public.get_match_detail(private.sample_group_id(), '60000000-0000-0000-0000-000000000831') ->> 'code'],
  ARRAY['GROUP_NOT_FOUND', 'GROUP_NOT_FOUND', 'MATCH_NOT_FOUND'],
  'an OAuth token gets the same answers as for a group that does not exist');

SELECT set_config('request.jwt.claims', '{"role": "authenticated"}', true);
SELECT throws_ok($$ SELECT public.get_group_seasons(private.sample_group_id()) $$, '42501', NULL,
  'a request without a user is refused');
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"role": "anon"}', true);
SET LOCAL ROLE anon;
SELECT is(
  (SELECT count(*) FROM public.players) + (SELECT count(*) FROM public.matches), 0::bigint,
  'signed-out callers read nothing');
RESET ROLE;

-- ------------------------------------------------------------
-- MAR-835: it keeps itself recent
-- ------------------------------------------------------------
SELECT set_config('request.jwt.claims', '', true);

-- What the scheduled job runs.
DO $$ BEGIN EXECUTE (SELECT command FROM cron.job WHERE jobname = 'refresh-sample-group' AND active); END $$;

SELECT results_eq(
  $$ SELECT (SELECT count(*) FROM public.players WHERE group_id = private.sample_group_id()),
       (SELECT max(date) > now() - interval '4 days' FROM public.matches WHERE group_id = private.sample_group_id()),
       (SELECT count(DISTINCT m.id) FROM public.matches AS m
         JOIN public.match_events AS e ON e.match_id = m.id JOIN public.match_votes AS v ON v.match_id = m.id
         WHERE m.group_id = private.sample_group_id()) >= 60,
       EXISTS (SELECT 1 FROM public.group_season_snapshots WHERE group_id = private.sample_group_id()) $$,
  $$ VALUES (8::bigint, true, true, true) $$,
  'the job builds a group with recent matches, highlights, votes and a closed season'
);

-- The job's first run of a quarter, in winter and in summer time.
CREATE FUNCTION pg_temp.opening(p_now timestamptz) RETURNS TABLE (quarter integer, matches bigint, ranked boolean)
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM private.refresh_sample_group(p_now);
  RETURN QUERY
    SELECT s.quarter::integer,
      (SELECT count(*) FROM public.matches AS m
        WHERE m.group_id = s.group_id AND m.date >= s.starts_at AND m.date < p_now),
      EXISTS (SELECT 1 FROM public.group_season_standings AS t
        WHERE t.group_id = s.group_id AND t.year = s.year AND t.quarter = s.quarter)
    FROM public.group_seasons AS s
    WHERE s.group_id = private.sample_group_id() AND s.starts_at <= p_now AND s.ends_at > p_now;
END;
$$;
SELECT results_eq(
  $$ SELECT * FROM pg_temp.opening('2026-01-01 11:30+00') UNION ALL SELECT * FROM pg_temp.opening('2026-07-01 11:30+00') $$,
  $$ VALUES (1, 1::bigint, true), (3, 1::bigint, true) $$,
  'a new season has a match from its first day'
);

SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT private.refresh_sample_group()', '42501', NULL, 'the apps cannot run the refresh');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
