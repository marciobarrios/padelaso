BEGIN;

SELECT plan(8);

-- ------------------------------------------------------------
-- Fixtures: a member's group with three matches (1, 10 and 20 November; Eva
-- plays only the last) and an outsider's group with one. Recording a match
-- replays the group's Elo into public.group_rating_events.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000091', 'ratings-member@example.com'),
  ('10000000-0000-0000-0000-000000000092', 'ratings-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000091', 'Ratings group', 'P', 'RATIN1', '10000000-0000-0000-0000-000000000091'),
  ('20000000-0000-0000-0000-000000000092', 'Outsider group', 'P', 'RATIN2', '10000000-0000-0000-0000-000000000092');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000091', '10000000-0000-0000-0000-000000000091', 'member'),
  ('20000000-0000-0000-0000-000000000092', '10000000-0000-0000-0000-000000000092', 'member');

INSERT INTO public.players (id, name, emoji, group_id)
VALUES
  ('50000000-0000-0000-0000-000000000091', 'Ana', 'A', '20000000-0000-0000-0000-000000000091'),
  ('50000000-0000-0000-0000-000000000092', 'Pablo', 'P', '20000000-0000-0000-0000-000000000091'),
  ('50000000-0000-0000-0000-000000000093', 'Lucia', 'L', '20000000-0000-0000-0000-000000000091'),
  ('50000000-0000-0000-0000-000000000094', 'Marta', 'M', '20000000-0000-0000-0000-000000000091'),
  ('50000000-0000-0000-0000-000000000095', 'Eva', 'E', '20000000-0000-0000-0000-000000000091'),
  ('50000000-0000-0000-0000-000000000096', 'Oscar', 'O', '20000000-0000-0000-0000-000000000092'),
  ('50000000-0000-0000-0000-000000000097', 'Rosa', 'R', '20000000-0000-0000-0000-000000000092'),
  ('50000000-0000-0000-0000-000000000098', 'Sara', 'S', '20000000-0000-0000-0000-000000000092'),
  ('50000000-0000-0000-0000-000000000099', 'Tomas', 'T', '20000000-0000-0000-0000-000000000092');

INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets)
VALUES
  (
    '60000000-0000-0000-0000-000000000091', '20000000-0000-0000-0000-000000000091',
    '10000000-0000-0000-0000-000000000091', '2026-11-01T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000091', '50000000-0000-0000-0000-000000000092']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000093', '50000000-0000-0000-0000-000000000094']::uuid[],
    '[{"team1Score": 6, "team2Score": 3}]'
  ),
  (
    '60000000-0000-0000-0000-000000000092', '20000000-0000-0000-0000-000000000091',
    '10000000-0000-0000-0000-000000000091', '2026-11-10T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000091', '50000000-0000-0000-0000-000000000093']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000092', '50000000-0000-0000-0000-000000000094']::uuid[],
    '[{"team1Score": 6, "team2Score": 4}]'
  ),
  (
    '60000000-0000-0000-0000-000000000093', '20000000-0000-0000-0000-000000000091',
    '10000000-0000-0000-0000-000000000091', '2026-11-20T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000091', '50000000-0000-0000-0000-000000000095']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000092', '50000000-0000-0000-0000-000000000093']::uuid[],
    '[{"team1Score": 6, "team2Score": 2}]'
  ),
  (
    '60000000-0000-0000-0000-000000000094', '20000000-0000-0000-0000-000000000092',
    '10000000-0000-0000-0000-000000000092', '2026-11-05T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000096', '50000000-0000-0000-0000-000000000097']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000098', '50000000-0000-0000-0000-000000000099']::uuid[],
    '[{"team1Score": 6, "team2Score": 0}]'
  );

-- Each player's row after the 10 November match, read as the owner.
CREATE TEMP TABLE expected AS
SELECT e.player_id, e.rating_after AS rating, e.match_number AS matches, e.match_id AS last_match_id
FROM public.group_rating_events AS e
WHERE e.match_id = '60000000-0000-0000-0000-000000000092';
GRANT SELECT ON expected TO authenticated;

CREATE FUNCTION pg_temp.act_as(p_user uuid)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated'
  )::text, true);
$function$;

-- ------------------------------------------------------------
-- Privileges
-- ------------------------------------------------------------
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_group_ratings_before(uuid, timestamptz)', 'execute'),
  'anon cannot execute get_group_ratings_before'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.get_group_ratings_before(uuid, timestamptz)', 'execute'),
  'authenticated can execute get_group_ratings_before'
);
SELECT is(
  (SELECT p.prosecdef FROM pg_catalog.pg_proc AS p WHERE p.oid = 'public.get_group_ratings_before(uuid, timestamptz)'::regprocedure),
  false,
  'get_group_ratings_before runs as the caller, under RLS'
);

-- ------------------------------------------------------------
-- A member
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000091');

SELECT results_eq(
  $$ SELECT * FROM public.get_group_ratings_before('20000000-0000-0000-0000-000000000091', '2026-11-15T00:00:00Z') ORDER BY player_id $$,
  $$ SELECT * FROM expected ORDER BY player_id $$,
  'a member gets each player''s latest rating and match count before the date, and no later match'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_group_ratings_before('20000000-0000-0000-0000-000000000091', '2026-11-20T19:00:00Z')
   WHERE last_match_id = '60000000-0000-0000-0000-000000000093'),
  0,
  'a match played exactly at the date is left out'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_group_ratings_before('20000000-0000-0000-0000-000000000091', '2026-11-30T00:00:00Z')
   WHERE last_match_id = '60000000-0000-0000-0000-000000000093'),
  4,
  'after the last match, its four players carry it as their latest'
);

SELECT is_empty(
  $$ SELECT * FROM public.get_group_ratings_before('20000000-0000-0000-0000-000000000092', '2026-11-30T00:00:00Z') $$,
  'a member gets nothing for a group they are not in'
);

-- ------------------------------------------------------------
-- The outsider
-- ------------------------------------------------------------
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000092');

SELECT is_empty(
  $$ SELECT * FROM public.get_group_ratings_before('20000000-0000-0000-0000-000000000091', '2026-11-30T00:00:00Z') $$,
  'a non-member cannot read the group''s ratings'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
