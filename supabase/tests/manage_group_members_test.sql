-- MAR-396: admins change members' roles and remove members; nobody else
-- can, and a group never loses its last admin.
BEGIN;

SELECT plan(22);

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000003961', 'admin@example.com'),
  ('10000000-0000-0000-0000-000000003962', 'member@example.com'),
  ('10000000-0000-0000-0000-000000003963', 'other-member@example.com'),
  ('10000000-0000-0000-0000-000000003964', 'outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000003961', 'Managed', 'M', 'MANG01', '10000000-0000-0000-0000-000000003961'),
  ('20000000-0000-0000-0000-000000003962', 'Elsewhere', 'E', 'MANG02', '10000000-0000-0000-0000-000000003964');

INSERT INTO public.group_members (group_id, user_id, role, joined_at)
VALUES
  ('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003961', 'admin', '2026-01-01'),
  ('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'member', '2026-01-02'),
  ('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003963', 'member', '2026-01-03'),
  ('20000000-0000-0000-0000-000000003962', '10000000-0000-0000-0000-000000003964', 'admin', '2026-01-01');

INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
VALUES ('50000000-0000-0000-0000-000000003963', 'Removed', 'R', '20000000-0000-0000-0000-000000003961',
        '10000000-0000-0000-0000-000000003963', '10000000-0000-0000-0000-000000003963');

CREATE FUNCTION pg_temp.act_as(p_user uuid)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated'
  )::text, true);
$function$;

CREATE FUNCTION pg_temp.role_of(p_group uuid, p_user uuid)
RETURNS text
LANGUAGE sql
AS $function$
  SELECT role FROM public.group_members WHERE group_id = p_group AND user_id = p_user;
$function$;

SELECT ok(
  NOT has_function_privilege('anon', 'public.set_group_member_role(uuid,uuid,text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.remove_group_member(uuid,uuid)', 'EXECUTE'),
  'signed-out callers can execute neither function'
);

SELECT is(
  (SELECT count(*)::int FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'group_members' AND cmd IN ('UPDATE', 'ALL')
     AND permissive = 'PERMISSIVE'),
  0,
  'no policy lets anyone update memberships directly'
);

SET LOCAL ROLE authenticated;

-- A plain member is refused.
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000003962');

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'admin') $$,
  '42501', 'Only group admins can change members',
  'a plain member can''t make themselves admin'
);

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003961', 'member') $$,
  '42501', 'Only group admins can change members',
  'a plain member can''t demote the admin'
);

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'owner') $$,
  '42501', 'Only group admins can change members',
  'a plain member is refused whatever role they send'
);

SELECT throws_ok(
  $$ SELECT public.remove_group_member('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003963') $$,
  '42501', 'Only group admins can change members',
  'a plain member can''t remove anyone'
);

-- A non-member, even one who is admin elsewhere, is refused.
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000003964');

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'admin') $$,
  '42501', 'Only group admins can change members',
  'a non-member can''t change roles'
);

SELECT throws_ok(
  $$ SELECT public.remove_group_member('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962') $$,
  '42501', 'Only group admins can change members',
  'a non-member can''t remove anyone'
);

-- The admin.
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000003961');

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'owner') $$,
  '22023', NULL,
  'only admin and member are roles'
);

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003964', 'admin') $$,
  'P0002', NULL,
  'someone outside the group can''t be given a role in it'
);

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003961', 'member') $$,
  'PA001', 'A group needs at least one admin',
  'the only admin can''t demote themselves'
);

SELECT throws_ok(
  $$ SELECT public.remove_group_member('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003961') $$,
  'PA001', 'A group needs at least one admin',
  'the only admin can''t remove themselves'
);

SELECT lives_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'admin') $$,
  'an admin makes a member admin'
);

SELECT is(pg_temp.role_of('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962'), 'admin',
  'and they are admin');

SELECT lives_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003961', 'member') $$,
  'with another admin, an admin can step down'
);

-- The new admin is now the only one.
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000003962');

SELECT throws_ok(
  $$ SELECT public.set_group_member_role('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003962', 'member') $$,
  'PA001', 'A group needs at least one admin',
  'the new only admin can''t step down either'
);

SELECT lives_ok(
  $$ SELECT public.remove_group_member('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003963') $$,
  'an admin removes a member'
);

SELECT lives_ok(
  $$ SELECT public.remove_group_member('20000000-0000-0000-0000-000000003961', '10000000-0000-0000-0000-000000003963') $$,
  'removing them again is fine'
);

RESET ROLE;

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.group_members
              WHERE group_id = '20000000-0000-0000-0000-000000003961' AND user_id = '10000000-0000-0000-0000-000000003963'),
  'the removed member no longer belongs to the group'
);

SELECT is(
  (SELECT group_id::text FROM public.players WHERE id = '50000000-0000-0000-0000-000000003963'),
  '20000000-0000-0000-0000-000000003961',
  'their player stays in the group'
);

-- The only member of Elsewhere leaves; whoever joins next becomes its admin.
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000003964');
DELETE FROM public.group_members
WHERE group_id = '20000000-0000-0000-0000-000000003962' AND user_id = '10000000-0000-0000-0000-000000003964';
RESET ROLE;

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000003962', '10000000-0000-0000-0000-000000003963', 'member');

SELECT is(pg_temp.role_of('20000000-0000-0000-0000-000000003962', '10000000-0000-0000-0000-000000003963'), 'admin',
  'someone joining a group with no admin joins as its admin');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000003962', '10000000-0000-0000-0000-000000003962', 'member');

SELECT is(pg_temp.role_of('20000000-0000-0000-0000-000000003962', '10000000-0000-0000-0000-000000003962'), 'member',
  'the next one joins as a plain member');

SELECT * FROM finish();
ROLLBACK;
