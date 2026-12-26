BEGIN;

SELECT plan(27);

-- MAR-795: members propose matches and sign up as their own player; the first
-- `spots` sign-ups are in and the rest wait; nobody outside the group sees or
-- changes any of it.

-- 1 admin, 2 proposer, 3 to 5 members, 6 outsider with a group of their own.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000079500' || n)::uuid, 'scheduled-' || n || '@example.com'
FROM generate_series(1, 6) AS n;

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000795', 'Scheduled', 'S', 'SCH795', '10000000-0000-0000-0000-000000795001'),
  ('20000000-0000-0000-0000-000000007950', 'Other', 'O', 'OTH795', '10000000-0000-0000-0000-000000795006');

INSERT INTO public.group_members (group_id, user_id, role)
SELECT '20000000-0000-0000-0000-000000000795'::uuid, ('10000000-0000-0000-0000-00000079500' || n)::uuid, CASE n WHEN 1 THEN 'admin' ELSE 'member' END
FROM generate_series(1, 5) AS n
UNION ALL
SELECT '20000000-0000-0000-0000-000000007950', '10000000-0000-0000-0000-000000795006', 'admin';

-- Player n is account n's.
INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
SELECT ('50000000-0000-0000-0000-00000079500' || n)::uuid, 'Player ' || n, 'P',
  CASE n WHEN 6 THEN '20000000-0000-0000-0000-000000007950' ELSE '20000000-0000-0000-0000-000000000795' END::uuid,
  ('10000000-0000-0000-0000-00000079500' || n)::uuid, ('10000000-0000-0000-0000-00000079500' || n)::uuid
FROM generate_series(1, 6) AS n;

-- 1: two spots. 2: cancelled. 3: already started. All proposed by account 2.
INSERT INTO public.scheduled_matches (id, group_id, created_by, starts_at, spots, cancelled_at)
VALUES
  ('70000000-0000-0000-0000-000000795001', '20000000-0000-0000-0000-000000000795', '10000000-0000-0000-0000-000000795002', now() + interval '1 day', 2, NULL),
  ('70000000-0000-0000-0000-000000795002', '20000000-0000-0000-0000-000000000795', '10000000-0000-0000-0000-000000795002', now() + interval '1 day', 4, now()),
  ('70000000-0000-0000-0000-000000795003', '20000000-0000-0000-0000-000000000795', '10000000-0000-0000-0000-000000795002', now() - interval '1 minute', 4, NULL);

CREATE FUNCTION pg_temp.act_as(p_account int, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000079500' || p_account, 'role', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

CREATE FUNCTION pg_temp.sign_up(p_match int, p_player int)
RETURNS void
LANGUAGE sql
AS $function$
  INSERT INTO public.scheduled_match_signups (scheduled_match_id, player_id)
  VALUES (('70000000-0000-0000-0000-00000079500' || p_match)::uuid, ('50000000-0000-0000-0000-00000079500' || p_player)::uuid);
$function$;

-- Match 1's players in order; the ones waiting in brackets.
CREATE FUNCTION pg_temp.places()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT string_agg(CASE WHEN waiting THEN '(' || right(player_id::text, 1) || ')' ELSE right(player_id::text, 1) END, ' ' ORDER BY place)
  FROM public.scheduled_match_places WHERE scheduled_match_id = '70000000-0000-0000-0000-000000795001';
$function$;

SET LOCAL ROLE authenticated;

-- Proposing
SELECT pg_temp.act_as(3);
SELECT results_eq(
  $$INSERT INTO public.scheduled_matches (group_id, starts_at) VALUES ('20000000-0000-0000-0000-000000000795', now() + interval '2 days')
    RETURNING spots::int, created_by$$,
  $$VALUES (4, '10000000-0000-0000-0000-000000795003'::uuid)$$,
  'a member proposes a match, with 4 spots unless they say otherwise'
);
SELECT throws_ok(
  $$INSERT INTO public.scheduled_matches (group_id, starts_at) VALUES ('20000000-0000-0000-0000-000000007950', now() + interval '1 day')$$,
  '42501', NULL, 'nobody proposes a match in a group they are not in'
);
SELECT throws_ok(
  $$INSERT INTO public.scheduled_matches (group_id, starts_at, created_by) VALUES ('20000000-0000-0000-0000-000000000795', now() + interval '1 day', '10000000-0000-0000-0000-000000795002')$$,
  '42501', NULL, 'nobody proposes a match in someone else''s name'
);

-- Signing up, and the waiting list
SELECT lives_ok('SELECT pg_temp.sign_up(1, 3)', 'a member signs up');
SELECT throws_ok('SELECT pg_temp.sign_up(1, 3)', '23505', NULL, 'a player signs up once');
SELECT throws_ok('SELECT pg_temp.sign_up(1, 4)', '42501', NULL, 'a member cannot sign up someone else''s player');
SELECT throws_ok('SELECT pg_temp.sign_up(2, 3)', '42501', NULL, 'a cancelled match takes no sign-ups');
SELECT throws_ok('SELECT pg_temp.sign_up(3, 3)', '42501', NULL, 'a match that started takes no sign-ups');
SELECT throws_ok(
  $$INSERT INTO public.scheduled_match_signups (scheduled_match_id, player_id, position) VALUES ('70000000-0000-0000-0000-000000795001', '50000000-0000-0000-0000-000000795003', 0)$$,
  '42501', NULL, 'nobody picks their place in the order'
);
SELECT pg_temp.act_as(4);
SELECT pg_temp.sign_up(1, 4);
SELECT pg_temp.act_as(5);
SELECT pg_temp.sign_up(1, 5);
SELECT pg_temp.act_as(1);
SELECT pg_temp.sign_up(1, 1);
SELECT is(pg_temp.places(), '3 4 (5) (1)', 'once the spots are taken, the next ones wait in order');

SELECT pg_temp.act_as(4);
DELETE FROM public.scheduled_match_signups WHERE player_id = '50000000-0000-0000-0000-000000795003';
SELECT is(pg_temp.places(), '3 4 (5) (1)', 'a member cannot take someone else off the match');
DELETE FROM public.scheduled_match_signups WHERE player_id = '50000000-0000-0000-0000-000000795004';
SELECT is(pg_temp.places(), '3 5 (1)', 'when someone drops out, the first one waiting gets the spot');
SELECT pg_temp.sign_up(1, 4);
SELECT is(pg_temp.places(), '3 5 (1) (4)', 'whoever comes back goes to the end');

-- Editing and cancelling
UPDATE public.scheduled_matches SET spots = 4 WHERE id = '70000000-0000-0000-0000-000000795001';
SELECT is(pg_temp.places(), '3 5 (1) (4)', 'a member who did not propose the match cannot edit it');
SELECT pg_temp.act_as(2);
UPDATE public.scheduled_matches SET spots = 3 WHERE id = '70000000-0000-0000-0000-000000795001';
SELECT is(pg_temp.places(), '3 5 1 (4)', 'the proposer edits it, and a new spot goes to the first one waiting');
SELECT throws_ok(
  $$UPDATE public.scheduled_matches SET group_id = '20000000-0000-0000-0000-000000007950' WHERE id = '70000000-0000-0000-0000-000000795001'$$,
  '42501', NULL, 'a scheduled match cannot move to another group'
);
DELETE FROM public.scheduled_match_signups WHERE player_id = '50000000-0000-0000-0000-000000795005';
SELECT is(pg_temp.places(), '3 1 4', 'the proposer takes someone off the match');
SELECT pg_temp.act_as(1);
SELECT results_eq(
  $$UPDATE public.scheduled_matches SET cancelled_at = now() WHERE id = '70000000-0000-0000-0000-000000795001' RETURNING 1$$,
  'VALUES (1)', 'an admin cancels a match someone else proposed'
);
UPDATE public.scheduled_matches SET cancelled_at = NULL WHERE id = '70000000-0000-0000-0000-000000795001';

-- Outside the group
SELECT pg_temp.act_as(6);
SELECT is_empty('SELECT 1 FROM public.scheduled_matches', 'a non-member cannot read scheduled matches');
SELECT is_empty('SELECT 1 FROM public.scheduled_match_signups', 'a non-member cannot read who signed up');
SELECT is_empty('SELECT 1 FROM public.scheduled_match_places', 'a non-member cannot read who is in');
SELECT throws_ok('SELECT pg_temp.sign_up(1, 6)', '42501', NULL, 'a non-member cannot sign up');
SELECT is_empty(
  $$UPDATE public.scheduled_matches SET cancelled_at = now() RETURNING 1$$, 'a non-member cannot cancel a match'
);
SELECT is_empty('DELETE FROM public.scheduled_match_signups RETURNING 1', 'a non-member cannot take anyone off a match');

SELECT pg_temp.act_as(3, 'mcp-client');
SELECT is_empty('SELECT 1 FROM public.scheduled_match_places', 'an OAuth client token cannot read who is in');

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok('SELECT 1 FROM public.scheduled_match_places', '42501', NULL, 'a visitor cannot read who is in');

-- A deleted player keeps their row and loses their spot, whoever is reading.
RESET ROLE;
UPDATE public.players SET deleted_at = now(), user_id = NULL WHERE id = '50000000-0000-0000-0000-000000795003';
SELECT is(pg_temp.places(), '1 4', 'a deleted player holds no spot');

SELECT * FROM finish();
ROLLBACK;
