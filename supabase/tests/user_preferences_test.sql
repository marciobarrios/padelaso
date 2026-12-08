BEGIN;

SELECT plan(28);

INSERT INTO auth.users (id, email)
VALUES
  ('12000000-0000-0000-0000-000000000001', 'owner@example.com'),
  ('12000000-0000-0000-0000-000000000002', 'other@example.com');

-- Claims as Supabase sets them for a request. OAuth server tokens add client_id.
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
SELECT columns_are(
  'public', 'user_preferences', ARRAY['user_id', 'locale'],
  'user_preferences holds only the owner and the locale (OAuth clients read every column)'
);

SELECT col_is_null('public', 'user_preferences', 'locale', 'locale is nullable (null = Automático)');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.user_preferences'::regclass),
  'RLS is enabled'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.user_preferences', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.user_preferences', 'INSERT')
    AND NOT has_table_privilege('anon', 'public.user_preferences', 'UPDATE'),
  'signed-out callers have no access'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.user_preferences', 'DELETE')
    AND NOT has_column_privilege('authenticated', 'public.user_preferences', 'user_id', 'UPDATE'),
  'signed-in callers cannot delete rows or move a row to another account'
);

-- ------------------------------------------------------------
-- Automático by default: an account without a row reads nothing.
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('12000000-0000-0000-0000-000000000001');

SELECT is_empty(
  $$ SELECT locale FROM public.user_preferences $$,
  'a new account has no stored preference (Automático)'
);

-- ------------------------------------------------------------
-- The owner sets a language, changes it, and goes back to Automático.
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ INSERT INTO public.user_preferences (locale) VALUES ('en') $$,
  'the owner saves a language without sending a user id'
);

SELECT results_eq(
  $$ SELECT user_id, locale FROM public.user_preferences $$,
  $$ VALUES ('12000000-0000-0000-0000-000000000001'::uuid, 'en'::text) $$,
  'the row belongs to the caller'
);

SELECT lives_ok(
  $$ INSERT INTO public.user_preferences (locale) VALUES ('es')
     ON CONFLICT (user_id) DO UPDATE SET locale = excluded.locale $$,
  'the owner changes the language with an upsert'
);

SELECT is((SELECT locale FROM public.user_preferences), 'es', 'the change is saved');

SELECT lives_ok(
  $$ UPDATE public.user_preferences SET locale = NULL $$,
  'the owner sets it back to Automático'
);

SELECT is(
  (SELECT count(*)::integer FROM public.user_preferences WHERE locale IS NULL),
  1,
  'Automático is stored as null'
);

-- ------------------------------------------------------------
-- Only supported codes.
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ UPDATE public.user_preferences SET locale = 'ca' $$,
  'Catalan is a supported code'
);

SELECT throws_ok(
  $$ UPDATE public.user_preferences SET locale = 'fr' $$,
  '23514', NULL, 'an unsupported code is rejected'
);

SELECT throws_ok(
  $$ UPDATE public.user_preferences SET locale = 'EN' $$,
  '23514', NULL, 'codes are exact: no other casing'
);

SELECT throws_ok(
  $$ UPDATE public.user_preferences SET locale = '' $$,
  '23514', NULL, 'an empty code is rejected (use null for Automático)'
);

-- ------------------------------------------------------------
-- Another user can neither read nor change the owner's setting.
-- ------------------------------------------------------------
UPDATE public.user_preferences SET locale = 'en';
SELECT pg_temp.act_as('12000000-0000-0000-0000-000000000002');

SELECT is_empty(
  $$ SELECT locale FROM public.user_preferences $$,
  'another user cannot read the owner''s setting'
);

WITH changed AS (UPDATE public.user_preferences SET locale = 'es' RETURNING 1)
INSERT INTO affected SELECT 'other update', count(*) FROM changed;
SELECT is((SELECT rows FROM affected WHERE name = 'other update'), 0,
  'another user''s update touches no rows');

SELECT throws_ok(
  $$ INSERT INTO public.user_preferences (user_id, locale)
     VALUES ('12000000-0000-0000-0000-000000000001', 'es') $$,
  '42501', NULL, 'another user cannot create a row for the owner'
);

SELECT throws_ok(
  $$ UPDATE public.user_preferences SET user_id = '12000000-0000-0000-0000-000000000002' $$,
  '42501', NULL, 'nobody can move a row to another account'
);

SELECT lives_ok(
  $$ INSERT INTO public.user_preferences (locale) VALUES ('es') $$,
  'the other user keeps their own, separate setting'
);

-- ------------------------------------------------------------
-- OAuth client tokens (MCP) read their own user's setting (MAR-323), and
-- nothing else: no other row, and no writes.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('12000000-0000-0000-0000-000000000001', 'mcp-client');

SELECT results_eq(
  $$ SELECT user_id, locale FROM public.user_preferences $$,
  $$ VALUES ('12000000-0000-0000-0000-000000000001'::uuid, 'en'::text) $$,
  'an OAuth client token reads only its own user''s preferences'
);

SELECT throws_ok(
  $$ INSERT INTO public.user_preferences (locale) VALUES ('es')
     ON CONFLICT (user_id) DO UPDATE SET locale = excluded.locale $$,
  '42501', NULL, 'an OAuth client token cannot write preferences'
);

WITH changed AS (UPDATE public.user_preferences SET locale = 'es' RETURNING 1)
INSERT INTO affected SELECT 'oauth update', count(*) FROM changed;
SELECT is((SELECT rows FROM affected WHERE name = 'oauth update'), 0,
  'an OAuth client token cannot change its own preferences');

SELECT throws_ok(
  $$ DELETE FROM public.user_preferences $$,
  '42501', NULL, 'an OAuth client token cannot delete preferences'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_preferences'
      AND permissive = 'RESTRICTIVE' AND cmd = 'SELECT'
  ),
  'no restrictive policy hides the row from OAuth reads'
);

-- ------------------------------------------------------------
-- The owner's setting is unchanged, and goes with the account.
-- ------------------------------------------------------------
RESET ROLE;

-- As the superuser this sees every row, including ones other local runs left
-- in the shared database, so look only at this test's two accounts.
SELECT results_eq(
  $$ SELECT user_id, locale FROM public.user_preferences
     WHERE user_id IN ('12000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000002')
     ORDER BY user_id $$,
  $$ VALUES ('12000000-0000-0000-0000-000000000001'::uuid, 'en'::text),
            ('12000000-0000-0000-0000-000000000002'::uuid, 'es'::text) $$,
  'each account kept its own setting'
);

DELETE FROM auth.users WHERE id = '12000000-0000-0000-0000-000000000001';

SELECT is_empty(
  $$ SELECT 1 FROM public.user_preferences WHERE user_id = '12000000-0000-0000-0000-000000000001' $$,
  'deleting an account deletes its preferences'
);

SELECT * FROM finish();
ROLLBACK;
