BEGIN;

SELECT plan(6);

-- MAR-797: a scheduled match gets one result, from its own group.

-- 1 and 2 share a group; 3 has another one.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000079700' || n)::uuid, 'scheduled-result-' || n || '@example.com'
FROM generate_series(1, 3) AS n;

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000797', 'Results', 'R', 'RES797', '10000000-0000-0000-0000-000000797001'),
  ('20000000-0000-0000-0000-000000007970', 'Other', 'O', 'OTH797', '10000000-0000-0000-0000-000000797003');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000797', '10000000-0000-0000-0000-000000797001', 'admin'),
  ('20000000-0000-0000-0000-000000000797', '10000000-0000-0000-0000-000000797002', 'member'),
  ('20000000-0000-0000-0000-000000007970', '10000000-0000-0000-0000-000000797003', 'admin');

-- Players 1 to 4 are in the first group, 5 to 8 in the other.
INSERT INTO public.players (id, name, emoji, group_id)
SELECT ('50000000-0000-0000-0000-00000079700' || n)::uuid, 'Player ' || n, 'P',
  CASE WHEN n > 4 THEN '20000000-0000-0000-0000-000000007970' ELSE '20000000-0000-0000-0000-000000000797' END::uuid
FROM generate_series(1, 8) AS n;

INSERT INTO public.scheduled_matches (id, group_id, created_by, starts_at)
VALUES ('70000000-0000-0000-0000-000000000797', '20000000-0000-0000-0000-000000000797', '10000000-0000-0000-0000-000000797001', now() - interval '1 hour');

-- Records the scheduled match as an account, with four players from p_first on.
CREATE FUNCTION pg_temp.record(p_account int, p_group text, p_first int)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000079700' || p_account, 'role', 'authenticated')::text, true);
  INSERT INTO public.matches (group_id, created_by, team1, team2, sets, scheduled_match_id)
  SELECT p_group::uuid, ('10000000-0000-0000-0000-00000079700' || p_account)::uuid, ids[1:2], ids[3:4],
    '[{"team1Score": 6, "team2Score": 3}]', '70000000-0000-0000-0000-000000000797'
  FROM (SELECT array_agg(('50000000-0000-0000-0000-00000079700' || n)::uuid ORDER BY n) AS ids
        FROM generate_series(p_first, p_first + 3) AS n) AS p;
END;
$function$;

SET LOCAL ROLE authenticated;

SELECT throws_ok(
  $$SELECT pg_temp.record(3, '20000000-0000-0000-0000-000000007970', 5)$$,
  '23503', NULL, 'a match cannot be the result of another group''s scheduled match'
);
SELECT throws_ok(
  $$SELECT pg_temp.record(3, '20000000-0000-0000-0000-000000000797', 1)$$,
  '42501', NULL, 'a non-member cannot record a group''s scheduled match'
);
SELECT lives_ok(
  $$SELECT pg_temp.record(2, '20000000-0000-0000-0000-000000000797', 1)$$,
  'a member records a match someone else proposed'
);
SELECT throws_ok(
  $$SELECT pg_temp.record(1, '20000000-0000-0000-0000-000000000797', 1)$$,
  '23505', NULL, 'a scheduled match is recorded once'
);
DELETE FROM public.matches WHERE scheduled_match_id = '70000000-0000-0000-0000-000000000797';
SELECT lives_ok(
  $$SELECT pg_temp.record(1, '20000000-0000-0000-0000-000000000797', 1)$$,
  'once that match is deleted, the scheduled one can be recorded again'
);

RESET ROLE;
SELECT lives_ok(
  $$DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-000000000797'$$,
  'a group with a recorded scheduled match can be deleted'
);

SELECT * FROM finish();
ROLLBACK;
