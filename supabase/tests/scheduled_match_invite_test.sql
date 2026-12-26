BEGIN;

SELECT plan(18);

-- MAR-798: a scheduled match's link shows it before joining, and joining from
-- it takes a spot. Wrong links count as wrong invite codes.

-- 1 the group's admin, 2 to 6 people outside it.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000079800' || n)::uuid, 'match-invite-' || n || '@example.com'
FROM generate_series(1, 6) AS n;

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000798', 'Invited', 'I', 'INV798', '10000000-0000-0000-0000-000000798001'),
  ('20000000-0000-0000-0000-000000007980', 'Other', 'O', 'OTH798', '10000000-0000-0000-0000-000000798001');
INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000000798', '10000000-0000-0000-0000-000000798001', 'admin');
INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
VALUES ('50000000-0000-0000-0000-000000798001', 'Ana', 'A', '20000000-0000-0000-0000-000000000798',
  '10000000-0000-0000-0000-000000798001', '10000000-0000-0000-0000-000000798001');

-- 1: two spots, one taken by Ana. 2: cancelled. 3: already started.
INSERT INTO public.scheduled_matches (id, group_id, starts_at, place, spots, cancelled_at)
VALUES
  ('70000000-0000-0000-0000-000000798001', '20000000-0000-0000-0000-000000000798', now() + interval '1 day', 'Club', 2, NULL),
  ('70000000-0000-0000-0000-000000798002', '20000000-0000-0000-0000-000000000798', now() + interval '1 day', NULL, 4, now()),
  ('70000000-0000-0000-0000-000000798003', '20000000-0000-0000-0000-000000000798', now() - interval '1 minute', NULL, 4, NULL);
INSERT INTO public.scheduled_match_signups (scheduled_match_id, player_id)
VALUES ('70000000-0000-0000-0000-000000798001', '50000000-0000-0000-0000-000000798001');

CREATE FUNCTION pg_temp.act_as(p_account int)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000079800' || p_account, 'role', 'authenticated')::text, true);
$function$;

CREATE FUNCTION pg_temp.match(p_match int)
RETURNS uuid
LANGUAGE sql
AS $function$ SELECT ('70000000-0000-0000-0000-00000079800' || p_match)::uuid; $function$;

CREATE FUNCTION pg_temp.join_match(p_match int, p_name text, p_code text DEFAULT 'INV798')
RETURNS jsonb
LANGUAGE sql
AS $function$ SELECT public.join_group_by_scheduled_match(p_code, pg_temp.match(p_match), p_name, 'P'); $function$;

-- Match 1's players in order; the ones waiting in brackets.
CREATE FUNCTION pg_temp.places()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT string_agg(CASE WHEN waiting THEN '(' || name || ')' ELSE name END, ' ' ORDER BY place)
  FROM public.scheduled_match_places JOIN public.players ON players.id = player_id
  WHERE scheduled_match_id = pg_temp.match(1);
$function$;

-- What the link shows
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SET LOCAL ROLE service_role;
SELECT results_eq(
  $$SELECT group_name, place, spots_left, cancelled FROM public.get_scheduled_match_invite('INV798', pg_temp.match(1), '198.51.100.1')$$,
  $$VALUES ('Invited'::text, 'Club'::text, 1, false)$$,
  'a visitor with the link sees the match and its spots left'
);
SELECT is(
  (SELECT cancelled FROM public.get_scheduled_match_invite('INV798', pg_temp.match(2), '198.51.100.1')), true,
  'a cancelled match''s link still finds it'
);
SELECT is(
  (SELECT count(*)::int FROM generate_series(1, 10) AS attempt
   WHERE NOT EXISTS (SELECT 1 FROM public.get_scheduled_match_invite(
     CASE WHEN attempt % 2 = 0 THEN 'WRONG' ELSE 'OTH798' END, pg_temp.match(1), '198.51.100.2'))),
  10, 'the match shows nothing without its own group''s code'
);
SELECT throws_ok(
  $$SELECT * FROM public.get_scheduled_match_invite('INV798', pg_temp.match(1), '198.51.100.2')$$,
  'PT429', NULL, 'after ten wrong links in an hour, the visitor cannot open a valid one'
);

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$SELECT * FROM public.get_scheduled_match_invite('INV798', pg_temp.match(1), '198.51.100.3')$$,
  '42501', NULL, 'nobody dodges the limit by calling the database directly'
);
SELECT throws_ok($$SELECT pg_temp.join_match(1, 'Anon')$$, '42501', NULL, 'nobody joins signed out');

-- Joining
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(2);
SELECT is(pg_temp.join_match(1, 'Bea', 'NOPE'), NULL::jsonb, 'a wrong code joins nothing');
SELECT is(pg_temp.join_match(1, 'Bea') ->> 'spot', 'taken', 'someone new joins and takes the last spot in one step');
SELECT is(pg_temp.join_match(1, 'Bea') ->> 'spot', 'taken', 'a retry finds the spot already theirs');
SELECT is(pg_temp.places(), 'Ana Bea', 'the new player is in, once');

SELECT pg_temp.act_as(3);
SELECT is(pg_temp.join_match(1, 'Carla') ->> 'spot', 'full', 'a full match says so');
SELECT is(pg_temp.places(), 'Ana Bea', 'and puts nobody on the waiting list without asking');
SELECT isnt_empty(
  $$SELECT 1 FROM public.players WHERE name = 'Carla' AND user_id = auth.uid()$$, 'but they still join, with their player'
);
SELECT is(pg_temp.join_match(2, 'Carla') ->> 'spot', 'closed', 'a cancelled match takes no sign-ups');
SELECT is(pg_temp.join_match(3, 'Carla') ->> 'spot', 'closed', 'a match that started takes no sign-ups');

-- When the app has to ask who they are
RESET ROLE;
UPDATE public.scheduled_matches SET spots = 4 WHERE id = pg_temp.match(1);
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(4);
SELECT is(
  pg_temp.join_match(1, 'bea') @> '{"player_id": null, "spot": "free"}', true,
  'a name someone else has makes no second player'
);
RESET ROLE;
INSERT INTO public.players (name, emoji, group_id) VALUES ('Dani', 'D', '20000000-0000-0000-0000-000000000798');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(5);
SELECT is(
  pg_temp.join_match(1, 'Daniel') @> '{"player_id": null, "spot": "free"}', true,
  'with a player nobody has linked, a new member is asked who they are'
);

-- The limit is the one for invite codes
RESET ROLE;
INSERT INTO private.invite_code_failures (subject)
SELECT 'user:10000000-0000-0000-0000-000000798006' FROM generate_series(1, 10);
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(6);
SELECT throws_ok(
  $$SELECT pg_temp.join_match(1, 'Eva')$$, 'PT429', NULL, 'an account that tried too many wrong codes cannot join from a match either'
);

SELECT * FROM finish();
ROLLBACK;
