BEGIN;

SELECT plan(9);

INSERT INTO auth.users (id, email)
VALUES
  ('11000000-0000-0000-0000-000000000001', 'organiser@example.com'),
  ('11000000-0000-0000-0000-000000000002', 'friend@example.com'),
  ('11000000-0000-0000-0000-000000000003', 'stranger@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES (
  '21000000-0000-0000-0000-000000000001',
  'Los del jueves',
  '🎾',
  'PRV123',
  '11000000-0000-0000-0000-000000000001'
);

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('21000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'admin'),
  ('21000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000002', 'member');

-- ------------------------------------------------------------
-- Shape and privileges
-- ------------------------------------------------------------
SELECT is(
  (
    SELECT proargnames
    FROM pg_proc
    WHERE oid = 'public.get_group_invite_preview(text)'::regprocedure
  ),
  ARRAY['code', 'name', 'emoji', 'member_count'],
  'exposes only name, emoji and member_count'
);

SELECT is(
  (
    SELECT proconfig
    FROM pg_proc
    WHERE oid = 'public.get_group_invite_preview(text)'::regprocedure
  ),
  ARRAY['search_path=""'],
  'has an empty search_path'
);

SELECT ok(
  has_function_privilege('anon', 'public.get_group_invite_preview(text)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.get_group_invite_preview(text)', 'EXECUTE'),
  'anon and authenticated can read invite previews'
);

-- ------------------------------------------------------------
-- Signed-out reads
-- ------------------------------------------------------------
SET LOCAL ROLE anon;

SELECT results_eq(
  $$ SELECT name, emoji, member_count FROM public.get_group_invite_preview('PRV123') $$,
  $$ VALUES ('Los del jueves'::text, '🎾'::text, 2) $$,
  'a signed-out visitor sees the group name, emoji and member count'
);

SELECT results_eq(
  $$ SELECT name FROM public.get_group_invite_preview('  prv123 ') $$,
  $$ VALUES ('Los del jueves'::text) $$,
  'codes are matched case-insensitively and trimmed'
);

SELECT is_empty(
  $$ SELECT * FROM public.get_group_invite_preview('NOPE00') $$,
  'an unknown code returns no rows'
);

SELECT is_empty(
  $$ SELECT * FROM public.get_group_invite_preview(repeat('A', 17)) $$,
  'oversized codes return no rows'
);

RESET ROLE;

-- ------------------------------------------------------------
-- Signed-in non-member: preview only, no membership side effect
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '11000000-0000-0000-0000-000000000003';

SELECT results_eq(
  $$ SELECT member_count FROM public.get_group_invite_preview('PRV123') $$,
  $$ VALUES (2) $$,
  'a signed-in non-member sees the preview'
);

RESET ROLE;

SELECT is(
  (
    SELECT count(*)::integer
    FROM public.group_members
    WHERE user_id = '11000000-0000-0000-0000-000000000003'
  ),
  0,
  'reading a preview never joins the group'
);

SELECT * FROM finish();
ROLLBACK;
