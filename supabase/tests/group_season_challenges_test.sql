BEGIN;

SELECT plan(11);

-- MAR-778: a season's goal is stored once. Members of the group read it and add
-- the current season's; nobody changes it, and nobody else sees it.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000007781', 'challenge-member@example.com'),
  ('10000000-0000-0000-0000-000000007782', 'challenge-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000007781', 'Challenge group', 'C', 'CHAL01', '10000000-0000-0000-0000-000000007781');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000007781', '10000000-0000-0000-0000-000000007781', 'member');

INSERT INTO public.group_seasons (group_id, year, quarter, starts_on, ends_on, timezone, starts_at, ends_at, closes_at, rule_version, status, closed_at)
VALUES
  ('20000000-0000-0000-0000-000000007781', 2026, 3, '2026-07-01', '2026-09-30', 'UTC', '2026-07-01Z', '2026-10-01Z', '2026-10-08Z', 1, 'closed', '2026-10-08Z'),
  ('20000000-0000-0000-0000-000000007781', 2026, 4, '2026-10-01', '2026-12-31', 'UTC', '2026-10-01Z', '2027-01-01Z', '2027-01-08Z', 1, 'active', NULL);

CREATE FUNCTION pg_temp.act_as(p_user uuid, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

CREATE FUNCTION pg_temp.add_challenge(p_quarter int, p_goal int)
RETURNS void
LANGUAGE sql
AS $function$
  INSERT INTO public.group_season_challenges (group_id, year, quarter, goal)
  VALUES ('20000000-0000-0000-0000-000000007781', 2026, p_quarter, p_goal);
$function$;

SET LOCAL ROLE authenticated;

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000007782');
SELECT throws_ok('SELECT pg_temp.add_challenge(4, 40)', '42501', NULL, 'a non-member cannot add a challenge');

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000007781', 'mcp-client');
SELECT throws_ok('SELECT pg_temp.add_challenge(4, 40)', '42501', NULL, 'an OAuth client token cannot add a challenge');

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000007781');
SELECT throws_ok('SELECT pg_temp.add_challenge(3, 40)', '42501', NULL, 'a member cannot add a challenge to a season that ended');
SELECT lives_ok('SELECT pg_temp.add_challenge(4, 40)', 'a member adds the current season''s challenge');
SELECT throws_ok('SELECT pg_temp.add_challenge(4, 50)', '23505', NULL, 'a season has one challenge');
SELECT lives_ok(
  $$INSERT INTO public.group_season_challenges (group_id, year, quarter, goal)
    VALUES ('20000000-0000-0000-0000-000000007781', 2026, 4, 50) ON CONFLICT (group_id, year, quarter) DO NOTHING$$,
  'a second member adding it at the same time is ignored'
);
SELECT results_eq(
  $$SELECT quarter::int, goal::int FROM public.group_season_challenges$$,
  $$VALUES (4, 40)$$,
  'a member reads the first goal stored'
);
SELECT throws_ok(
  $$UPDATE public.group_season_challenges SET goal = 1$$, '42501', NULL, 'a member cannot change the goal'
);
SELECT throws_ok(
  $$DELETE FROM public.group_season_challenges$$, '42501', NULL, 'a member cannot delete the challenge'
);

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000007782');
SELECT is_empty('SELECT 1 FROM public.group_season_challenges', 'a non-member cannot read the challenge');

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok('SELECT 1 FROM public.group_season_challenges', '42501', NULL, 'a visitor cannot read challenges');

SELECT * FROM finish();
ROLLBACK;
