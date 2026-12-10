-- MAR-496: the Wrapped banner a user closed, and the players who asked not to
-- be named in the group's Wrapped.
BEGIN;

SELECT plan(23);

INSERT INTO auth.users (id, email)
VALUES
  ('14960000-0000-0000-0000-000000000001', 'owner@example.com'),
  ('14960000-0000-0000-0000-000000000002', 'member@example.com'),
  ('14960000-0000-0000-0000-000000000003', 'outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('24960000-0000-0000-0000-000000000001', 'Wrapped group', 'W', 'WRP496', '14960000-0000-0000-0000-000000000001'),
  ('24960000-0000-0000-0000-000000000002', 'Other group', 'O', 'WRP497', '14960000-0000-0000-0000-000000000003');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('24960000-0000-0000-0000-000000000001', '14960000-0000-0000-0000-000000000001', 'admin'),
  ('24960000-0000-0000-0000-000000000001', '14960000-0000-0000-0000-000000000002', 'member'),
  ('24960000-0000-0000-0000-000000000002', '14960000-0000-0000-0000-000000000003', 'admin');

-- Ana is the owner's player, Bea the member's, Carla nobody's; Olga plays in the other group.
INSERT INTO public.players (id, name, emoji, created_by, group_id, user_id)
VALUES
  ('34960000-0000-0000-0000-000000000001', 'Ana', 'A', '14960000-0000-0000-0000-000000000001', '24960000-0000-0000-0000-000000000001', '14960000-0000-0000-0000-000000000001'),
  ('34960000-0000-0000-0000-000000000002', 'Bea', 'B', '14960000-0000-0000-0000-000000000001', '24960000-0000-0000-0000-000000000001', '14960000-0000-0000-0000-000000000002'),
  ('34960000-0000-0000-0000-000000000003', 'Carla', 'C', '14960000-0000-0000-0000-000000000001', '24960000-0000-0000-0000-000000000001', NULL),
  ('34960000-0000-0000-0000-000000000004', 'Olga', 'O', '14960000-0000-0000-0000-000000000003', '24960000-0000-0000-0000-000000000002', '14960000-0000-0000-0000-000000000003');

CREATE FUNCTION pg_temp.act_as(p_user uuid, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

CREATE TEMP TABLE affected (name text PRIMARY KEY, rows integer);
GRANT ALL ON affected TO authenticated;

-- ------------------------------------------------------------
-- Shape and privileges
-- ------------------------------------------------------------
SELECT ok(
  (SELECT bool_and(relrowsecurity) FROM pg_class
   WHERE oid IN ('public.wrapped_banner_dismissals'::regclass, 'public.wrapped_opt_outs'::regclass)),
  'RLS is enabled on both tables'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.wrapped_banner_dismissals', 'SELECT,INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('anon', 'public.wrapped_opt_outs', 'SELECT,INSERT,UPDATE,DELETE'),
  'signed-out callers have no access'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.wrapped_banner_dismissals', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.wrapped_opt_outs', 'UPDATE')
    AND NOT has_column_privilege('authenticated', 'public.wrapped_banner_dismissals', 'dismissed_at', 'INSERT'),
  'signed-in callers cannot move rows or backdate a dismissal'
);

-- ------------------------------------------------------------
-- The banner: closed per account and year, shown again by deleting the row.
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000001');

SELECT lives_ok(
  $$ INSERT INTO public.wrapped_banner_dismissals (year) VALUES (2026) $$,
  'the owner closes the 2026 banner without sending a user id'
);

SELECT results_eq(
  $$ SELECT user_id, year::integer FROM public.wrapped_banner_dismissals $$,
  $$ VALUES ('14960000-0000-0000-0000-000000000001'::uuid, 2026) $$,
  'the row belongs to the caller'
);

SELECT lives_ok(
  $$ INSERT INTO public.wrapped_banner_dismissals (year) VALUES (2026) ON CONFLICT DO NOTHING $$,
  'closing it again is harmless'
);

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_banner_dismissals (year) VALUES (2025) $$,
  '23514', NULL, 'there is no Wrapped before 2026'
);

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_banner_dismissals (user_id, year)
     VALUES ('14960000-0000-0000-0000-000000000002', 2027) $$,
  '42501', NULL, 'nobody closes the banner for someone else'
);

SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000002');

SELECT is_empty($$ SELECT year FROM public.wrapped_banner_dismissals $$,
  'another user cannot see what the owner closed');

WITH gone AS (DELETE FROM public.wrapped_banner_dismissals RETURNING 1)
INSERT INTO affected SELECT 'other banner delete', count(*) FROM gone;
SELECT is((SELECT rows FROM affected WHERE name = 'other banner delete'), 0,
  'another user cannot show the owner''s banner again');

SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000001');

WITH gone AS (DELETE FROM public.wrapped_banner_dismissals WHERE year = 2026 RETURNING 1)
INSERT INTO affected SELECT 'owner banner delete', count(*) FROM gone;
SELECT is((SELECT rows FROM affected WHERE name = 'owner banner delete'), 1,
  'the owner shows the banner again from Settings');

-- ------------------------------------------------------------
-- Opt-outs: only your own live player; members read them.
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ INSERT INTO public.wrapped_opt_outs (player_id, group_id)
     VALUES ('34960000-0000-0000-0000-000000000001', '24960000-0000-0000-0000-000000000001') $$,
  'the owner opts their own player out'
);

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_opt_outs (player_id, group_id)
     VALUES ('34960000-0000-0000-0000-000000000002', '24960000-0000-0000-0000-000000000001') $$,
  '42501', NULL, 'a member cannot opt out another member''s player'
);

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_opt_outs (player_id, group_id)
     VALUES ('34960000-0000-0000-0000-000000000003', '24960000-0000-0000-0000-000000000001') $$,
  '42501', NULL, 'nor a player nobody is linked to'
);

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_opt_outs (player_id, group_id)
     VALUES ('34960000-0000-0000-0000-000000000001', '24960000-0000-0000-0000-000000000002') $$,
  '42501', NULL, 'the row names the player''s own group'
);

SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000002');

SELECT results_eq(
  $$ SELECT player_id FROM public.wrapped_opt_outs $$,
  $$ VALUES ('34960000-0000-0000-0000-000000000001'::uuid) $$,
  'another member reads the group''s opt-outs, to leave the player unnamed'
);

WITH gone AS (DELETE FROM public.wrapped_opt_outs RETURNING 1)
INSERT INTO affected SELECT 'member opt-out delete', count(*) FROM gone;
SELECT is((SELECT rows FROM affected WHERE name = 'member opt-out delete'), 0,
  'another member cannot opt the player back in');

-- ------------------------------------------------------------
-- A non-member can neither read nor write the group's opt-outs.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000003');

SELECT is_empty($$ SELECT player_id FROM public.wrapped_opt_outs $$,
  'a non-member cannot read the group''s opt-outs');

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_opt_outs (player_id, group_id)
     VALUES ('34960000-0000-0000-0000-000000000004', '24960000-0000-0000-0000-000000000001') $$,
  '42501', NULL, 'a non-member cannot add a row to the group'
);

WITH gone AS (DELETE FROM public.wrapped_opt_outs RETURNING 1)
INSERT INTO affected SELECT 'outsider opt-out delete', count(*) FROM gone;
SELECT is((SELECT rows FROM affected WHERE name = 'outsider opt-out delete'), 0,
  'a non-member cannot remove the group''s opt-outs');

-- ------------------------------------------------------------
-- OAuth client tokens (MCP) get nothing, even for the owner's own rows.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000001', 'mcp-client');

SELECT is_empty($$ SELECT player_id FROM public.wrapped_opt_outs $$,
  'an OAuth client token cannot read opt-outs');

SELECT throws_ok(
  $$ INSERT INTO public.wrapped_banner_dismissals (year) VALUES (2027) $$,
  '42501', NULL, 'an OAuth client token cannot close the banner'
);

-- ------------------------------------------------------------
-- The owner opts back in.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('14960000-0000-0000-0000-000000000001');

WITH gone AS (DELETE FROM public.wrapped_opt_outs RETURNING 1)
INSERT INTO affected SELECT 'owner opt-out delete', count(*) FROM gone;
SELECT is((SELECT rows FROM affected WHERE name = 'owner opt-out delete'), 1,
  'the owner opts their player back in');

SELECT * FROM finish();
ROLLBACK;
