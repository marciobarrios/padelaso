BEGIN;

SELECT plan(22);

-- MAR-820: people with a spot in a scheduled match hear about sign-ups, that
-- it's full, and once before it starts.

-- Accounts 1–6 are members, each with a player.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000082000' || n)::uuid, 'told-' || n || '@example.com'
FROM generate_series(1, 6) AS n;
INSERT INTO public.groups (id, name, emoji, invite_code, created_by, timezone)
VALUES ('20000000-0000-0000-0000-000000000820', 'Told', 'T', 'TLD820', '10000000-0000-0000-0000-000000820001', 'Atlantic/Canary');
INSERT INTO public.group_members (group_id, user_id)
SELECT '20000000-0000-0000-0000-000000000820', ('10000000-0000-0000-0000-00000082000' || n)::uuid
FROM generate_series(1, 6) AS n;
INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
SELECT ('50000000-0000-0000-0000-00000082000' || n)::uuid, 'P' || n, 'P', '20000000-0000-0000-0000-000000000820',
  ('10000000-0000-0000-0000-00000082000' || n)::uuid, '10000000-0000-0000-0000-000000820001'
FROM generate_series(1, 6) AS n;

CREATE FUNCTION pg_temp.m(p_n int) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('70000000-0000-0000-0000-00000082000' || p_n)::uuid $$;
CREATE FUNCTION pg_temp.plan_match(p_n int, p_in interval, p_spots int DEFAULT 4) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.scheduled_matches (id, group_id, created_by, starts_at, spots)
  VALUES (pg_temp.m(p_n), '20000000-0000-0000-0000-000000000820', '10000000-0000-0000-0000-000000820001', now() + p_in, p_spots);
$$;
-- Player p_player signed up p_ago.
CREATE FUNCTION pg_temp.sign_up(p_n int, p_player int, p_ago interval) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.scheduled_match_signups (scheduled_match_id, player_id, created_at)
  VALUES (pg_temp.m(p_n), ('50000000-0000-0000-0000-00000082000' || p_player)::uuid, now() - p_ago);
$$;
CREATE FUNCTION pg_temp.drop_out(p_n int, p_player int) RETURNS void
LANGUAGE sql AS $$
  DELETE FROM public.scheduled_match_signups
  WHERE scheduled_match_id = pg_temp.m(p_n) AND right(player_id::text, 1) = p_player::text;
$$;
-- A minute's run: who is told what about match n, as «account:kind[:new sign-ups]».
-- Empties the queue, as the sender does. Whoever is queued something that no
-- longer holds counts as told nothing.
CREATE FUNCTION pg_temp.told(p_n int) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_told text;
BEGIN
  PERFORM private.queue_scheduled_match_notifications();
  SELECT string_agg(
    right(q.user_id::text, 1) || ':' || replace(q.kind, 'scheduled_match_', '')
      || CASE q.kind WHEN 'scheduled_match_signup' THEN ':' || (SELECT string_agg(n, '+') FROM jsonb_array_elements_text(c -> 'players') AS n) ELSE '' END,
    ' ' ORDER BY q.user_id, q.kind::text)
  INTO v_told
  FROM private.notification_queue AS q
  CROSS JOIN LATERAL private.notification_content(q.group_id, q.user_id, q.kind, q.subject_id, q.details) AS c
  WHERE q.subject_id = pg_temp.m(p_n) AND c IS NOT NULL;
  DELETE FROM private.notification_queue;
  RETURN v_told;
END;
$$;

-- ------------------------------------------------------------
-- Sign-ups
-- ------------------------------------------------------------
SELECT pg_temp.plan_match(1, '1 day');
SELECT pg_temp.sign_up(1, 1, '1 hour');
SELECT is(pg_temp.told(1), NULL, 'whoever signs up is not told about it');
SELECT pg_temp.sign_up(1, 2, '4 minutes');
SELECT pg_temp.sign_up(1, 3, '1 minute');
SELECT is(pg_temp.told(1), NULL, 'nobody is told while people keep signing up');
UPDATE public.scheduled_match_signups SET created_at = created_at - interval '30 minutes' WHERE scheduled_match_id = pg_temp.m(1);
SELECT is(pg_temp.told(1), '1:signup:P2+P3 2:signup:P3', 'then those already in are told once, of everyone after them');
SELECT is(pg_temp.told(1), NULL, 'and not again');
SELECT pg_temp.drop_out(1, 3);
SELECT is(pg_temp.told(1), NULL, 'nobody is told that someone dropped out');

-- ------------------------------------------------------------
-- Full
-- ------------------------------------------------------------
SELECT pg_temp.sign_up(1, 4, '130 seconds');
SELECT pg_temp.sign_up(1, 5, '125 seconds');
SELECT is(pg_temp.told(1), '1:full 2:full 4:full 5:full', 'everyone in is told it is full, instead of who signed up last');
SELECT is(pg_temp.told(1), NULL, 'once');
SELECT pg_temp.drop_out(1, 5);
SELECT pg_temp.sign_up(1, 6, '121 seconds');
SELECT is(pg_temp.told(1), '1:signup:P6 2:signup:P6 4:signup:P6 6:full', 'filled again, only the new one is told it is full');

SELECT pg_temp.plan_match(2, '1 day', 1);
SELECT pg_temp.sign_up(2, 1, '1 hour');
SELECT pg_temp.sign_up(2, 2, '30 minutes');
SELECT is(pg_temp.told(2), '1:full', 'the waiting list is not told');
SELECT pg_temp.drop_out(2, 1);
SELECT is(pg_temp.told(2), '2:full', 'until a spot is theirs');

INSERT INTO public.notification_mutes (group_id, user_id, kind)
VALUES ('20000000-0000-0000-0000-000000000820', '10000000-0000-0000-0000-000000820001', 'scheduled_match_full');
SELECT pg_temp.plan_match(3, '1 day', 2);
SELECT pg_temp.sign_up(3, 1, '1 hour');
SELECT pg_temp.sign_up(3, 2, '30 minutes');
SELECT is(pg_temp.told(3), '1:signup:P2 2:full', 'someone who turned that kind off still hears who signed up');

-- ------------------------------------------------------------
-- The reminder
-- ------------------------------------------------------------
SELECT pg_temp.plan_match(4, '121 minutes', 2);
SELECT pg_temp.sign_up(4, 4, '3 hours');
SELECT pg_temp.sign_up(4, 5, '3 hours');
SELECT pg_temp.sign_up(4, 6, '3 hours');
SELECT is(pg_temp.told(4), '4:full 5:full', 'no reminder more than two hours before');
UPDATE public.scheduled_matches SET starts_at = now() + interval '2 hours' WHERE id = pg_temp.m(4);
SELECT is(pg_temp.told(4), '4:reminder 5:reminder', 'two hours before, everyone with a spot is reminded');
SELECT is(pg_temp.told(4), NULL, 'once');
UPDATE public.scheduled_matches SET starts_at = now() + interval '1 day' WHERE id = pg_temp.m(4);
SELECT is(pg_temp.told(4), NULL, 'a match moved to later waits for its new time');
UPDATE public.scheduled_matches SET starts_at = now() + interval '1 hour' WHERE id = pg_temp.m(4);
SELECT pg_temp.drop_out(4, 4);
SELECT is(pg_temp.told(4), '5:reminder 6:full 6:reminder', 'and reminds whoever has a spot by then');
UPDATE public.scheduled_matches SET spots = 3 WHERE id = pg_temp.m(4);
SELECT pg_temp.sign_up(4, 4, '1 minute');
SELECT is(pg_temp.told(4), '4:reminder', 'someone who dropped out and signed up again is reminded');
SELECT pg_temp.drop_out(4, 4);
UPDATE public.scheduled_matches SET spots = 2 WHERE id = pg_temp.m(4);

-- ------------------------------------------------------------
-- What stops one already on its way
-- ------------------------------------------------------------
CREATE FUNCTION pg_temp.says(p_n int, p_account int) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT private.notification_content('20000000-0000-0000-0000-000000000820',
    ('10000000-0000-0000-0000-00000082000' || p_account)::uuid, 'scheduled_match_reminder', pg_temp.m(p_n), '{}');
$$;
UPDATE public.scheduled_matches SET place = 'Club', court_number = 3 WHERE id = pg_temp.m(4);
SELECT is(pg_temp.says(4, 5), jsonb_build_object('group', 'Told', 'timeZone', 'Atlantic/Canary',
  'startsAt', now() + interval '1 hour', 'place', 'Club', 'courtNumber', 3, 'spotsLeft', 0, 'players', '["P6"]'::jsonb),
  'it says when, in the group''s time zone, where and who else plays');
SELECT is(pg_temp.says(4, 4), NULL, 'not to someone who dropped out');
UPDATE public.scheduled_matches SET starts_at = now() + interval '3 hours' WHERE id = pg_temp.m(4);
SELECT is(pg_temp.says(4, 5), NULL, 'nor before a match moved to later');
UPDATE public.scheduled_matches SET starts_at = now() + interval '1 hour', cancelled_at = now() WHERE id = pg_temp.m(4);
SELECT is(pg_temp.says(4, 5), NULL, 'nor about a cancelled one');
SELECT is(pg_temp.told(4), NULL, 'which queues nothing either');

SELECT * FROM finish();
ROLLBACK;
