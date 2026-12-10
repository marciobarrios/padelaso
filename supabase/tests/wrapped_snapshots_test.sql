BEGIN;

SELECT plan(10);

-- MAR-498: each group's final Wrapped is stored once per year. Members of the
-- group read it; nobody else does, and nobody writes it through the API.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000004981', 'snapshot-member@example.com'),
  ('10000000-0000-0000-0000-000000004982', 'snapshot-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000004981', 'Snapshot group', 'S', 'SNAP01', '10000000-0000-0000-0000-000000004981'),
  ('20000000-0000-0000-0000-000000004982', 'Other group', 'O', 'SNAP02', '10000000-0000-0000-0000-000000004982');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000004981', '10000000-0000-0000-0000-000000004981', 'admin'),
  ('20000000-0000-0000-0000-000000004982', '10000000-0000-0000-0000-000000004982', 'admin');

CREATE FUNCTION pg_temp.act_as(p_user uuid, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

-- The server stores it with the service role.
SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$INSERT INTO public.wrapped_snapshots (group_id, year, snapshot)
    VALUES ('20000000-0000-0000-0000-000000004981', 2026, '{"version": 1, "year": 2026}')$$,
  'the service role stores a group''s snapshot'
);
SELECT throws_ok(
  $$INSERT INTO public.wrapped_snapshots (group_id, year, snapshot)
    VALUES ('20000000-0000-0000-0000-000000004981', 2026, '{"version": 1, "year": 2026, "other": true}')$$,
  '23505', NULL,
  'a group has one snapshot per year'
);
RESET ROLE;

SET LOCAL ROLE authenticated;

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004981');
SELECT is(
  (SELECT snapshot ->> 'year' FROM public.wrapped_snapshots WHERE group_id = '20000000-0000-0000-0000-000000004981' AND year = 2026),
  '2026',
  'a member reads their group''s snapshot'
);
SELECT throws_ok(
  $$INSERT INTO public.wrapped_snapshots (group_id, year, snapshot)
    VALUES ('20000000-0000-0000-0000-000000004981', 2025, '{}')$$,
  '42501', NULL,
  'a member cannot store a snapshot'
);
SELECT throws_ok(
  $$UPDATE public.wrapped_snapshots SET snapshot = '{}' WHERE group_id = '20000000-0000-0000-0000-000000004981'$$,
  '42501', NULL,
  'a member cannot change a snapshot'
);
SELECT throws_ok(
  $$DELETE FROM public.wrapped_snapshots WHERE group_id = '20000000-0000-0000-0000-000000004981'$$,
  '42501', NULL,
  'a member cannot delete a snapshot'
);

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004981', 'mcp-client');
SELECT is_empty(
  $$SELECT 1 FROM public.wrapped_snapshots$$,
  'an OAuth client token reads no snapshot'
);

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004982');
SELECT is_empty(
  $$SELECT 1 FROM public.wrapped_snapshots WHERE group_id = '20000000-0000-0000-0000-000000004981'$$,
  'a non-member cannot read another group''s snapshot'
);
SELECT throws_ok(
  $$INSERT INTO public.wrapped_snapshots (group_id, year, snapshot)
    VALUES ('20000000-0000-0000-0000-000000004982', 2026, '{}')$$,
  '42501', NULL,
  'a member cannot store a snapshot even for their own group'
);

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok(
  $$SELECT 1 FROM public.wrapped_snapshots$$,
  '42501', NULL,
  'a visitor cannot read snapshots'
);

SELECT * FROM finish();
ROLLBACK;
