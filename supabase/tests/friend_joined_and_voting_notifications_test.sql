BEGIN;

SELECT plan(20);

-- MAR-821: a group hears once about each friend who joins or claims their
-- player, and a match's players hear once that they can vote.

-- Accounts 1–3 have been members for a day, each with a player. 4–6 join later.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000082100' || n)::uuid, 'arrives-' || n || '@example.com'
FROM generate_series(1, 6) AS n;
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000821', 'Arrive', 'A', 'ARR821', '10000000-0000-0000-0000-000000821001');
INSERT INTO public.group_members (group_id, user_id, joined_at)
SELECT '20000000-0000-0000-0000-000000000821', ('10000000-0000-0000-0000-00000082100' || n)::uuid, now() - interval '1 day'
FROM generate_series(1, 3) AS n;
INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
SELECT ('50000000-0000-0000-0000-00000082100' || n)::uuid, 'P' || n, 'P', '20000000-0000-0000-0000-000000000821',
  CASE WHEN n <= 3 THEN ('10000000-0000-0000-0000-00000082100' || n)::uuid END, '10000000-0000-0000-0000-000000821001'
FROM generate_series(1, 6) AS n;
DELETE FROM private.group_arrivals;

CREATE FUNCTION pg_temp.act_as(p_account int) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000082100' || p_account, 'role', 'authenticated')::text, true);
$$;
-- As the apps do it.
CREATE FUNCTION pg_temp.join_group(p_account int) RETURNS void
LANGUAGE sql AS $$ SELECT pg_temp.act_as(p_account); SELECT public.join_group_by_code('ARR821'); $$;
CREATE FUNCTION pg_temp.claim_player(p_account int) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_temp.act_as(p_account);
  UPDATE public.players SET user_id = ('10000000-0000-0000-0000-00000082100' || p_account)::uuid
  WHERE id = ('50000000-0000-0000-0000-00000082100' || p_account)::uuid;
$$;
CREATE FUNCTION pg_temp.wait(p_time interval) RETURNS void
LANGUAGE sql AS $$
  UPDATE private.group_arrivals SET arrived_at = arrived_at - p_time;
  UPDATE public.group_members SET joined_at = joined_at - p_time WHERE group_id = '20000000-0000-0000-0000-000000000821';
$$;
-- A minute's run: who is told of whom, as «account:names». Empties the queue.
CREATE FUNCTION pg_temp.told() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_told text;
BEGIN
  PERFORM private.queue_friend_joined_notifications();
  SELECT string_agg(right(q.user_id::text, 1) || ':' || coalesce(
    (SELECT string_agg(n, '+') FROM jsonb_array_elements_text(c -> 'players') AS n), '?'), ' ' ORDER BY q.user_id)
  INTO v_told
  FROM private.notification_queue AS q
  CROSS JOIN LATERAL private.notification_content(q.group_id, q.user_id, q.kind, q.subject_id, q.details) AS c
  WHERE q.kind = 'friend_joined' AND c IS NOT NULL;
  DELETE FROM private.notification_queue;
  RETURN v_told;
END;
$$;

-- ------------------------------------------------------------
-- A friend joined
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.join_group(4);
RESET ROLE;
SELECT pg_temp.wait('4 minutes');
SELECT is(pg_temp.told(), NULL, 'nobody is told while they may still be picking their player');
SET LOCAL ROLE authenticated;
SELECT pg_temp.claim_player(4);
RESET ROLE;
SELECT pg_temp.wait('4 minutes');
SELECT is(pg_temp.told(), NULL, 'picking it starts the wait again');
SELECT pg_temp.wait('1 minute');
SELECT is(pg_temp.told(), '1:P4 2:P4 3:P4', 'then the others are told once about both, and the new one is not');
SELECT is(pg_temp.told(), NULL, 'and not again');

SET LOCAL ROLE authenticated;
SELECT pg_temp.join_group(4);
RESET ROLE;
SELECT pg_temp.wait('5 minutes');
SELECT is(pg_temp.told(), NULL, 'opening the link again as a member tells nobody');

INSERT INTO public.notification_mutes (group_id, user_id, kind)
VALUES ('20000000-0000-0000-0000-000000000821', '10000000-0000-0000-0000-000000821003', 'friend_joined');
SET LOCAL ROLE authenticated;
SELECT pg_temp.join_group(5);
RESET ROLE;
SELECT pg_temp.wait('2 minutes');
SET LOCAL ROLE authenticated;
SELECT pg_temp.join_group(6);
SELECT pg_temp.claim_player(6);
RESET ROLE;
SELECT pg_temp.wait('5 minutes');
SELECT is(pg_temp.told(), '1:P6 2:P6 4:P6 5:P6',
  'two together are one notification, naming who has a player; the first hears of the second, and whoever turned it off of nobody');

SET LOCAL ROLE authenticated;
SELECT pg_temp.claim_player(5);
RESET ROLE;
SELECT pg_temp.wait('5 minutes');
SELECT is(pg_temp.told(), '1:P5 2:P5 4:P5 6:P5', 'a member who claims their player later is told about then');

CREATE FUNCTION pg_temp.says_joined() RETURNS jsonb
LANGUAGE sql AS $$
  SELECT private.notification_content('20000000-0000-0000-0000-000000000821', '10000000-0000-0000-0000-000000821001',
    'friend_joined', '20000000-0000-0000-0000-000000000821', '{"people": ["10000000-0000-0000-0000-000000821005"]}');
$$;
SELECT is(pg_temp.says_joined(), '{"group": "Arrive", "members": 6, "players": ["P5"]}'::jsonb, 'it says who, and how many they are');
DELETE FROM public.group_members WHERE user_id = '10000000-0000-0000-0000-000000821005';
SELECT is(pg_temp.says_joined(), NULL, 'nothing about someone who has left since');

SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT * FROM private.group_arrivals', '42501', NULL, 'the apps cannot read who arrived');
RESET ROLE;

-- ------------------------------------------------------------
-- Voting is open
-- ------------------------------------------------------------
CREATE FUNCTION pg_temp.p(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('50000000-0000-0000-0000-00000082100' || p_n)::uuid $$;
CREATE FUNCTION pg_temp.m(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('60000000-0000-0000-0000-00000082100' || p_n)::uuid $$;
CREATE FUNCTION pg_temp.record(p_n int, p_live boolean DEFAULT false) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id, finished_at)
  VALUES (pg_temp.m(p_n), ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
    '[{"team1Score": 6, "team2Score": 4}]', '10000000-0000-0000-0000-000000821001',
    '20000000-0000-0000-0000-000000000821', CASE WHEN NOT p_live THEN now() END);
$$;
CREATE FUNCTION pg_temp.vote(p_n int, p_player int) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type)
  VALUES (pg_temp.m(p_n), pg_temp.p(p_player), pg_temp.p(1), 'mvp');
$$;
-- What each account would be sent about match n, of what is waiting.
CREATE FUNCTION pg_temp.waiting(p_n int) RETURNS text
LANGUAGE sql AS $$
  SELECT string_agg(right(q.user_id::text, 1) || ':' || q.kind, ' ' ORDER BY q.user_id, q.kind::text)
  FROM private.notification_queue AS q
  WHERE q.subject_id = pg_temp.m(p_n)
    AND private.notification_content(q.group_id, q.user_id, q.kind, q.subject_id, q.details) IS NOT NULL;
$$;
CREATE FUNCTION pg_temp.says(p_n int, p_account int, p_kind text) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT private.notification_content('20000000-0000-0000-0000-000000000821',
    ('10000000-0000-0000-0000-00000082100' || p_account)::uuid, p_kind, pg_temp.m(p_n), '{}');
$$;

INSERT INTO public.notification_mutes (group_id, user_id, kind) VALUES
  ('20000000-0000-0000-0000-000000000821', '10000000-0000-0000-0000-000000821002', 'match_recorded'),
  ('20000000-0000-0000-0000-000000000821', '10000000-0000-0000-0000-000000821003', 'voting_open');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT pg_temp.record(1);
RESET ROLE;
SELECT is(pg_temp.waiting(1), '2:voting_open 3:match_recorded 4:match_recorded',
  'recording a match tells each player once: that voting is open only to whoever turned the other off');
SELECT is(pg_temp.says(1, 4, 'match_recorded') -> 'canVote', 'true', 'that it was recorded also says they can vote');
SELECT is(pg_temp.says(1, 3, 'match_recorded') -> 'canVote', 'false', 'not to someone who turned voting off');
SELECT is(pg_temp.says(1, 2, 'voting_open'), '{"group": "Arrive"}'::jsonb, 'the other one only says voting is open');
SELECT is(pg_temp.says(1, 5, 'voting_open'), NULL, 'nobody else is asked to vote');
SELECT pg_temp.vote(1, 2);
SELECT pg_temp.vote(1, 4);
SELECT is(pg_temp.says(1, 2, 'voting_open'), NULL, 'someone who has voted since is not told');
SELECT is(pg_temp.says(1, 4, 'match_recorded') -> 'canVote', 'false', 'nor asked again');

UPDATE private.notification_queue SET send_after = now();
SET LOCAL ROLE authenticated;
UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 0}]' WHERE id = pg_temp.m(1);
RESET ROLE;
SELECT results_eq(
  $$SELECT count(*)::int, min(send_after) FROM private.notification_queue$$,
  $$VALUES (4, now() + interval '2 minutes')$$,
  'an edit postpones both kinds, and adds none'
);

SELECT pg_temp.record(3);
INSERT INTO public.notification_mutes (group_id, user_id, kind) VALUES
  ('20000000-0000-0000-0000-000000000821', '10000000-0000-0000-0000-000000821002', 'voting_open'),
  ('20000000-0000-0000-0000-000000000821', '10000000-0000-0000-0000-000000821004', 'match_recorded');
SELECT is(pg_temp.waiting(3), '3:match_recorded 4:voting_open',
  'turning both off stops it, and turning off the first while it waits leaves that voting is open');
SELECT pg_temp.record(2, true);
SELECT is(pg_temp.waiting(2), NULL, 'a live match has no voting to announce');

SELECT * FROM finish();
ROLLBACK;
