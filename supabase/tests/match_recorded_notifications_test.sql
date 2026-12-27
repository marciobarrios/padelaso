BEGIN;

SELECT plan(26);

-- MAR-819: recording a match tells its other players once, with their own Elo,
-- and the sender hands each notification out once.

-- Accounts 1–5 are members, 6 is not. Account 5 has no phone.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000081900' || n)::uuid, 'recorded-' || n || '@example.com'
FROM generate_series(1, 6) AS n;
INSERT INTO auth.sessions (id, user_id)
SELECT ('30000000-0000-0000-0000-00000081900' || n)::uuid, ('10000000-0000-0000-0000-00000081900' || n)::uuid
FROM generate_series(1, 6) AS n;
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000819', 'Recorded', 'R', 'REC819', '10000000-0000-0000-0000-000000819001');
INSERT INTO public.group_members (group_id, user_id)
SELECT '20000000-0000-0000-0000-000000000819', ('10000000-0000-0000-0000-00000081900' || n)::uuid
FROM generate_series(1, 5) AS n;
INSERT INTO public.players (id, name, emoji, group_id, created_by)
SELECT ('50000000-0000-0000-0000-00000081900' || n)::uuid, 'Player ' || n, 'P',
  '20000000-0000-0000-0000-000000000819', '10000000-0000-0000-0000-000000819001'
FROM generate_series(1, 6) AS n;
-- Player 6 has no account.
UPDATE public.players SET user_id = ('10000000-0000-0000-0000-00000081900' || right(id::text, 1))::uuid
WHERE group_id = '20000000-0000-0000-0000-000000000819' AND right(id::text, 1) <> '6';
INSERT INTO public.notification_devices (token, user_id, session_id, platform, locale)
SELECT 'phone-' || n, ('10000000-0000-0000-0000-00000081900' || n)::uuid,
  ('30000000-0000-0000-0000-00000081900' || n)::uuid, 'ios', 'ca'
FROM generate_series(1, 4) AS n;

CREATE FUNCTION pg_temp.act_as(p_account int) RETURNS void
LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000081900' || p_account, 'role', 'authenticated')::text, true);
$$;
CREATE FUNCTION pg_temp.p(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('50000000-0000-0000-0000-00000081900' || p_n)::uuid $$;
CREATE FUNCTION pg_temp.m(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('60000000-0000-0000-0000-00000081900' || p_n)::uuid $$;

-- Account 1 records match n: players 1 and 2 against 3 and p_fourth.
CREATE FUNCTION pg_temp.record(p_n int, p_fourth int DEFAULT 4, p_live boolean DEFAULT false) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id, finished_at)
  VALUES (pg_temp.m(p_n), ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(p_fourth)],
    '[{"team1Score": 6, "team2Score": 4}]', '10000000-0000-0000-0000-000000819001',
    '20000000-0000-0000-0000-000000000819', CASE WHEN NOT p_live THEN now() END);
$$;

-- Accounts with match n waiting, and empties the queue for the next case.
-- Voting (MAR-821) is queued with it and has its own tests.
CREATE FUNCTION pg_temp.waiting(p_n int) RETURNS text
LANGUAGE sql AS $$
  WITH gone AS (DELETE FROM private.notification_queue WHERE subject_id = pg_temp.m(p_n) RETURNING user_id, kind)
  SELECT string_agg(right(user_id::text, 1), ',' ORDER BY user_id) FROM gone WHERE kind = 'match_recorded';
$$;

-- ------------------------------------------------------------
-- Who is told, and when
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT pg_temp.record(1);
SELECT pg_temp.record(2, 6);
SELECT pg_temp.record(3, 4, true);
UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 5}]' WHERE id = pg_temp.m(3);
RESET ROLE;
SELECT is(pg_temp.waiting(1), '2,3,4', 'recording a match tells the other players, not whoever recorded it');
SELECT is(pg_temp.waiting(2), '2,3', 'a player without an account is skipped');
SELECT is(pg_temp.waiting(3), NULL, 'a live match tells nobody while it is played');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(2);
SELECT public.finish_match(pg_temp.m(3));
RESET ROLE;
SELECT is(pg_temp.waiting(3), '3,4', 'finishing it tells the others, not whoever started or finished it');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT pg_temp.record(4, 4, true);
SELECT pg_temp.act_as(2);
INSERT INTO public.matches (id, date, team1, team2, sets, created_by, group_id, finished_at)
VALUES (pg_temp.m(5), now() + interval '1 minute', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
  '[]', '10000000-0000-0000-0000-000000819002', '20000000-0000-0000-0000-000000000819', NULL);
RESET ROLE;
SELECT is(pg_temp.waiting(4), '2,3,4', 'a match finished by the next one also tells whoever started that one');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT pg_temp.record(6);
RESET ROLE;
UPDATE private.notification_queue SET send_after = now();
SET LOCAL ROLE authenticated;
UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 0}]' WHERE id = pg_temp.m(6);
UPDATE public.matches SET sets = '[{"team1Score": 0, "team2Score": 6}]' WHERE id = pg_temp.m(6);
UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 1}]' WHERE id = pg_temp.m(6);
RESET ROLE;
SELECT results_eq(
  $$SELECT count(*)::int, min(send_after) FROM private.notification_queue WHERE kind = 'match_recorded'$$,
  $$VALUES (3, now() + interval '2 minutes')$$,
  'editing it three times leaves one per player, and waits again'
);
SELECT pg_temp.waiting(6);
SET LOCAL ROLE authenticated;
UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 2}]' WHERE id = pg_temp.m(6);
UPDATE public.matches SET team2 = ARRAY[pg_temp.p(3), pg_temp.p(5)] WHERE id = pg_temp.m(6);
RESET ROLE;
SELECT is(pg_temp.waiting(6), '5', 'an edit after it was sent only tells a player it added');

-- ------------------------------------------------------------
-- Sending
-- ------------------------------------------------------------
DELETE FROM private.notification_sender;
INSERT INTO private.notification_sender (url, key)
VALUES ('http://127.0.0.1:9/send', '70000000-0000-0000-0000-000000000819');

-- As the web app's route calls it.
CREATE FUNCTION pg_temp.claim() RETURNS jsonb
LANGUAGE sql AS $$ SELECT public.claim_notifications('70000000-0000-0000-0000-000000000819') $$;
CREATE FUNCTION pg_temp.report(p_token text, p_outcome text) RETURNS void
LANGUAGE sql AS $$
  SELECT public.record_notification_results('70000000-0000-0000-0000-000000000819', jsonb_agg(
    jsonb_build_object('id', id, 'outcome', p_outcome, 'ticket', 'ticket-' || token)))
  FROM private.notification_deliveries WHERE token = p_token;
$$;
CREATE FUNCTION pg_temp.tokens(p_claim jsonb) RETURNS text
LANGUAGE sql AS $$ SELECT string_agg(m ->> 'token', ',' ORDER BY m ->> 'token') FROM jsonb_array_elements(p_claim -> 'messages') AS m $$;
CREATE FUNCTION pg_temp.requests() RETURNS int
LANGUAGE sql AS $$ SELECT count(*)::int FROM net.http_request_queue WHERE url = 'http://127.0.0.1:9/send' $$;
-- Everything waiting falls due.
CREATE FUNCTION pg_temp.later() RETURNS void
LANGUAGE sql AS $$
  UPDATE private.notification_queue SET send_after = now() WHERE group_id = '20000000-0000-0000-0000-000000000819';
  UPDATE private.notification_deliveries SET next_at = now();
$$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT pg_temp.record(7, 5);
RESET ROLE;
SELECT private.send_due_notifications();
SELECT is(pg_temp.requests(), 0, 'nothing is sent before it is due');
SELECT pg_temp.later();
SELECT private.send_due_notifications();
SELECT is(pg_temp.requests(), 1, 'once due, the web app is called');
SELECT is(pg_temp.waiting(7), NULL, 'and someone without a phone stops waiting');

SELECT throws_ok(
  $$SELECT public.claim_notifications('70000000-0000-0000-0000-000000000000')$$, '42501', NULL, 'only with the right key'
);
SELECT throws_ok(
  $$SELECT public.record_notification_results('70000000-0000-0000-0000-000000000000', '[]')$$, '42501', NULL,
  'reporting needs the right key too'
);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT pg_temp.claim()$$, '42501', NULL, 'the apps cannot claim notifications');
SELECT throws_ok($$SELECT pg_temp.report('phone-2', 'done')$$, '42501', NULL, 'nor report on them');
RESET ROLE;

CREATE TEMP TABLE claimed AS SELECT pg_temp.claim() AS claim;
SELECT is((SELECT pg_temp.tokens(claim) FROM claimed), 'phone-2,phone-3', 'each phone is handed out');
SELECT results_eq(
  $$SELECT m ->> 'locale', m -> 'content' FROM claimed, jsonb_array_elements(claim -> 'messages') AS m WHERE m ->> 'token' = 'phone-3'$$,
  $$SELECT 'ca', jsonb_build_object('group', 'Recorded', 'result', 'loss', 'ratingBefore', rating_before, 'ratingAfter', rating_after, 'canVote', true)
    FROM public.group_rating_events WHERE match_id = pg_temp.m(7) AND player_id = pg_temp.p(3)$$,
  'with its language and only its own Elo change'
);
SELECT pg_temp.later();
SELECT is(pg_temp.tokens(pg_temp.claim()), NULL, 'and never again, whatever happened to it');

SELECT pg_temp.report('phone-2', 'refused');
SELECT is(pg_temp.tokens(pg_temp.claim()), NULL, 'a refused one waits');
SELECT pg_temp.later();
SELECT is(pg_temp.tokens(pg_temp.claim()), 'phone-2', 'and is tried again');

SELECT pg_temp.report('phone-2', 'accepted');
SELECT pg_temp.later();
SELECT results_eq(
  $$SELECT claim -> 'messages', claim -> 'receipts' -> 0 ->> 'ticket' FROM (SELECT pg_temp.claim() AS claim) AS c$$,
  $$VALUES ('[]'::jsonb, 'ticket-phone-2')$$,
  'an accepted one is only asked about'
);
SELECT pg_temp.report('phone-2', 'gone');
SELECT is_empty($$SELECT 1 FROM public.notification_devices WHERE token = 'phone-2'$$, 'a phone that no longer exists is removed');

UPDATE private.notification_deliveries SET attempts = 6 WHERE token = 'phone-3';
SELECT pg_temp.report('phone-3', 'refused');
SELECT is_empty('SELECT * FROM private.notification_deliveries', 'the sixth refusal is the last');

-- ------------------------------------------------------------
-- What stops one already on its way
-- ------------------------------------------------------------
SELECT pg_temp.act_as(1);
SELECT pg_temp.record(8);
SELECT pg_temp.later();
SELECT private.send_due_notifications();
SELECT is((SELECT count(*)::int FROM private.notification_deliveries WHERE kind = 'match_recorded'), 2, 'two phones left to tell');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(3);
INSERT INTO public.notification_mutes (group_id, kind) VALUES
  ('20000000-0000-0000-0000-000000000819', 'match_recorded'), ('20000000-0000-0000-0000-000000000819', 'voting_open');
RESET ROLE;
SELECT results_eq($$SELECT token FROM private.notification_deliveries WHERE kind = 'match_recorded'$$, $$VALUES ('phone-4')$$, 'turning the kind off stops it');

UPDATE public.notification_devices SET user_id = '10000000-0000-0000-0000-000000819001' WHERE token = 'phone-4';
SELECT is(pg_temp.tokens(pg_temp.claim()), NULL, 'a phone now used by someone else does not get it');

DELETE FROM public.notification_mutes;
SELECT pg_temp.record(9);
SELECT pg_temp.later();
SELECT private.send_due_notifications();
DELETE FROM public.matches WHERE id = pg_temp.m(9);
SELECT is(pg_temp.tokens(pg_temp.claim()), NULL, 'nor is anyone told about a deleted match');

SELECT * FROM finish();
ROLLBACK;
