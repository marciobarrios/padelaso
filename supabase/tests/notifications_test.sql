BEGIN;

SELECT plan(25);

-- MAR-817: people register only their own phone and change only their own
-- settings; a burst leaves one waiting notification; signing out, leaving the
-- group or turning a kind off stops what it should.

-- 1 and 2 are members; 3 is in another group. Session n is account n's.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000081700' || n)::uuid, 'notify-' || n || '@example.com'
FROM generate_series(1, 3) AS n;

INSERT INTO auth.sessions (id, user_id)
SELECT ('30000000-0000-0000-0000-00000081700' || n)::uuid, ('10000000-0000-0000-0000-00000081700' || n)::uuid
FROM generate_series(1, 3) AS n;

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000817', 'Notify', 'N', 'NTF817', '10000000-0000-0000-0000-000000817001'),
  ('20000000-0000-0000-0000-000000008170', 'Other', 'O', 'OTH817', '10000000-0000-0000-0000-000000817003');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000817', '10000000-0000-0000-0000-000000817001', 'admin'),
  ('20000000-0000-0000-0000-000000000817', '10000000-0000-0000-0000-000000817002', 'member'),
  ('20000000-0000-0000-0000-000000008170', '10000000-0000-0000-0000-000000817003', 'admin');

CREATE FUNCTION pg_temp.act_as(p_account int, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000081700' || p_account,
    'session_id', '30000000-0000-0000-0000-00000081700' || p_account,
    'role', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

CREATE FUNCTION pg_temp.queue(p_account int, p_kind text, p_details jsonb DEFAULT '{}', p_wait interval DEFAULT '1 minute')
RETURNS void
LANGUAGE sql
AS $function$
  SELECT private.queue_notification('20000000-0000-0000-0000-000000000817',
    ('10000000-0000-0000-0000-00000081700' || p_account)::uuid, p_kind,
    '60000000-0000-0000-0000-000000000817', now() + p_wait, p_details);
$function$;

-- What is waiting, as «account kind», in order.
CREATE FUNCTION pg_temp.waiting()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT string_agg(right(user_id::text, 1) || ' ' || kind, ', ' ORDER BY user_id, kind)
  FROM private.notification_queue WHERE group_id = '20000000-0000-0000-0000-000000000817';
$function$;

-- Phones
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT public.register_notification_device('phone-a', 'ios', 'es');
SELECT public.register_notification_device('phone-a', 'ios', 'ca');
SELECT results_eq(
  'SELECT token, user_id, locale FROM public.notification_devices',
  $$VALUES ('phone-a', '10000000-0000-0000-0000-000000817001'::uuid, 'ca')$$,
  'registering again updates the phone'
);
SELECT throws_ok(
  $$INSERT INTO public.notification_devices (token, user_id, session_id, platform, locale)
    VALUES ('phone-x', '10000000-0000-0000-0000-000000817002', '30000000-0000-0000-0000-000000817002', 'ios', 'es')$$,
  '42501', NULL, 'nobody registers a phone for someone else'
);

SELECT pg_temp.act_as(2);
SELECT is_empty('SELECT * FROM public.notification_devices', 'nobody sees someone else''s phones');
DELETE FROM public.notification_devices;
SELECT pg_temp.act_as(1);
SELECT is((SELECT count(*)::int FROM public.notification_devices), 1, 'nobody removes someone else''s phone');

SELECT pg_temp.act_as(2);
SELECT public.register_notification_device('phone-a', 'ios', 'en');
SELECT public.register_notification_device('phone-b', 'android', 'en');
SELECT is((SELECT count(*)::int FROM public.notification_devices), 2, 'a phone moves to the account that signs in on it');
SELECT pg_temp.act_as(1);
SELECT is_empty('SELECT * FROM public.notification_devices', 'and stops belonging to the one before');
SELECT pg_temp.act_as(2);
DELETE FROM public.notification_devices WHERE token = 'phone-b';
SELECT results_eq('SELECT token FROM public.notification_devices', $$VALUES ('phone-a')$$, 'people remove their own phones');

SELECT pg_temp.act_as(1, 'mcp-client');
SELECT throws_ok(
  $$SELECT public.register_notification_device('phone-c', 'ios', 'es')$$,
  '42501', NULL, 'an OAuth client cannot register a phone'
);
SELECT throws_ok(
  $$INSERT INTO public.notification_mutes (group_id, kind) VALUES ('20000000-0000-0000-0000-000000000817', 'voting_open')$$,
  '42501', NULL, 'an OAuth client cannot change settings'
);

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok(
  $$SELECT public.register_notification_device('phone-c', 'ios', 'es')$$,
  '42501', NULL, 'a signed-out caller cannot register a phone'
);

RESET ROLE;
DELETE FROM auth.sessions WHERE id = '30000000-0000-0000-0000-000000817002';
SELECT is_empty('SELECT * FROM public.notification_devices', 'signing out removes the phones of that session');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(2);
SELECT throws_ok(
  $$SELECT public.register_notification_device('phone-a', 'ios', 'es')$$,
  '23503', NULL, 'an access token from before signing out cannot register the phone again'
);
RESET ROLE;

-- Queue
SELECT pg_temp.queue(1, 'match_recorded', '{"edit": 1}');
SELECT pg_temp.queue(1, 'match_recorded', '{"edit": 2}');
SELECT pg_temp.queue(1, 'match_recorded', '{"edit": 3}', '5 minutes');
SELECT results_eq(
  'SELECT details, send_after FROM private.notification_queue',
  $$VALUES ('{"edit": 3}'::jsonb, now() + interval '5 minutes')$$,
  'a burst about one match leaves one waiting notification, the latest'
);
SELECT pg_temp.queue(1, 'voting_open');
SELECT pg_temp.queue(2, 'match_recorded');
SELECT pg_temp.queue(3, 'match_recorded');
SELECT is(pg_temp.waiting(), '1 match_recorded, 1 voting_open, 2 match_recorded', 'someone outside the group gets nothing, without an error');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
SELECT throws_ok('SELECT * FROM private.notification_queue', '42501', NULL, 'the apps cannot read the queue');
SELECT throws_ok(
  $$SELECT pg_temp.queue(2, 'voting_open')$$,
  '42501', NULL, 'the apps cannot queue a notification'
);

-- Settings
SELECT lives_ok(
  $$INSERT INTO public.notification_mutes (group_id, kind) VALUES ('20000000-0000-0000-0000-000000000817', 'match_recorded')$$,
  'a member turns a kind off'
);
SELECT throws_ok(
  $$INSERT INTO public.notification_mutes (group_id, kind) VALUES ('20000000-0000-0000-0000-000000000817', 'nonsense')$$,
  '23514', NULL, 'only known kinds can be turned off'
);
SELECT throws_ok(
  $$INSERT INTO public.notification_mutes (group_id, user_id, kind)
    VALUES ('20000000-0000-0000-0000-000000000817', '10000000-0000-0000-0000-000000817002', 'match_recorded')$$,
  '42501', NULL, 'nobody turns a kind off for someone else'
);
SELECT throws_ok(
  $$INSERT INTO public.notification_mutes (group_id, kind) VALUES ('20000000-0000-0000-0000-000000008170', 'match_recorded')$$,
  '42501', NULL, 'nobody has settings in a group they are not in'
);
SELECT pg_temp.act_as(2);
SELECT is_empty('SELECT * FROM public.notification_mutes', 'nobody sees someone else''s settings');
DELETE FROM public.notification_mutes;

RESET ROLE;
SELECT pg_temp.queue(1, 'match_recorded');
SELECT is(pg_temp.waiting(), '1 voting_open, 2 match_recorded', 'turning a kind off drops the waiting one and stops new ones, only for that person and kind');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(1);
DELETE FROM public.notification_mutes;
RESET ROLE;
SELECT pg_temp.queue(1, 'match_recorded');
SELECT is(pg_temp.waiting(), '1 match_recorded, 1 voting_open, 2 match_recorded', 'turning it back on lets new ones in');

-- Leaving, and deleting the account
DELETE FROM public.group_members WHERE user_id = '10000000-0000-0000-0000-000000817002';
SELECT is(pg_temp.waiting(), '1 match_recorded, 1 voting_open', 'leaving the group drops what was waiting there');

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(3);
SELECT public.register_notification_device('phone-d', 'ios', 'es');
RESET ROLE;
DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000817003';
SELECT is_empty('SELECT * FROM public.notification_devices', 'deleting the account removes its phones');

SELECT * FROM finish();
ROLLBACK;
