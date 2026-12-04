BEGIN;

SELECT plan(8);

INSERT INTO auth.users (id, email)
VALUES
  ('11000000-0000-0000-0000-000000000001', 'organiser@example.com'),
  ('11000000-0000-0000-0000-000000000002', 'friend@example.com');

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
    WHERE oid = 'public.get_group_invite_preview(text, text)'::regprocedure
  ),
  ARRAY['code', 'visitor', 'name', 'emoji', 'member_count'],
  'exposes only name, emoji and member_count'
);

SELECT is(
  (
    SELECT proconfig
    FROM pg_proc
    WHERE oid = 'public.get_group_invite_preview(text, text)'::regprocedure
  ),
  ARRAY['search_path=""'],
  'has an empty search_path'
);

-- Signed-out visitors go through the web server (service role), which passes
-- their IP; the anon key could otherwise pick any IP and skip the limit.
SELECT ok(
  has_function_privilege('service_role', 'public.get_group_invite_preview(text, text)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.get_group_invite_preview(text, text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.get_group_invite_preview(text, text)', 'EXECUTE'),
  'the web server and signed-in users can read invite previews, the anon key cannot'
);

-- ------------------------------------------------------------
-- Reads
-- ------------------------------------------------------------
SET LOCAL ROLE service_role;

SELECT results_eq(
  $$ SELECT name, emoji, member_count FROM public.get_group_invite_preview('PRV123', '203.0.113.1') $$,
  $$ VALUES ('Los del jueves'::text, '🎾'::text, 2) $$,
  'a visitor sees the group name, emoji and member count'
);

SELECT results_eq(
  $$ SELECT name FROM public.get_group_invite_preview('  prv123 ', '203.0.113.1') $$,
  $$ VALUES ('Los del jueves'::text) $$,
  'codes are matched case-insensitively and trimmed'
);

SELECT is_empty(
  $$ SELECT * FROM public.get_group_invite_preview('NOPE00', '203.0.113.1') $$,
  'an unknown code returns no rows'
);

SELECT is_empty(
  $$ SELECT * FROM public.get_group_invite_preview(repeat('A', 17), '203.0.113.1') $$,
  'oversized codes return no rows'
);

RESET ROLE;

SELECT is(
  (
    SELECT count(*)::integer
    FROM public.group_members
    WHERE group_id = '21000000-0000-0000-0000-000000000001'
  ),
  2,
  'reading a preview never joins anyone'
);

SELECT * FROM finish();
ROLLBACK;
