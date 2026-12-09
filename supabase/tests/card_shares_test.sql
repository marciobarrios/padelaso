BEGIN;

SELECT plan(12);

-- MAR-481: members record image card shares for their own groups; nobody
-- reads, changes or deletes them through the API, and rows carry no user.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000004811', 'shares-member@example.com'),
  ('10000000-0000-0000-0000-000000004812', 'shares-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000004811', 'Shares group', 'S', 'SHAR01', '10000000-0000-0000-0000-000000004811');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000004811', '10000000-0000-0000-0000-000000004811', 'admin');

CREATE FUNCTION pg_temp.act_as(p_user uuid, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

SELECT columns_are(
  'public', 'card_shares', ARRAY['id', 'group_id', 'card', 'format', 'action', 'platform', 'created_at'],
  'card_shares holds no user and nothing the card shows'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.card_shares'::regclass),
  'RLS is enabled'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.card_shares', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.card_shares', 'INSERT'),
  'anon has no access'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.card_shares', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.card_shares', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.card_shares', 'DELETE'),
  'signed-in users can only insert'
);

SET LOCAL ROLE authenticated;

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004811');
SELECT lives_ok(
  $$INSERT INTO public.card_shares (group_id, card, format, action, platform)
    VALUES ('20000000-0000-0000-0000-000000004811', 'match', 'story', 'share', 'android')$$,
  'a member records a share in their group'
);

SELECT throws_ok(
  $$INSERT INTO public.card_shares (group_id, card, format, action, platform)
    VALUES ('20000000-0000-0000-0000-000000004811', 'match', 'og', 'share', 'web')$$,
  '23514', NULL,
  'the link preview size is not a share'
);

SELECT throws_ok(
  $$INSERT INTO public.card_shares (group_id, card, format, action, platform)
    VALUES ('20000000-0000-0000-0000-000000004811', 'Ana García', 'square', 'share', 'web')$$,
  '23514', NULL,
  'the card is a route name, never free text'
);

SELECT throws_ok(
  $$SELECT count(*) FROM public.card_shares$$,
  '42501', NULL,
  'a member cannot read shares'
);

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004811', 'mcp-client');
SELECT throws_ok(
  $$INSERT INTO public.card_shares (group_id, card, format, action, platform)
    VALUES ('20000000-0000-0000-0000-000000004811', 'match', 'square', 'share', 'web')$$,
  '42501', NULL,
  'an OAuth client token cannot record shares'
);

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004812');
SELECT throws_ok(
  $$INSERT INTO public.card_shares (group_id, card, format, action, platform)
    VALUES ('20000000-0000-0000-0000-000000004811', 'match', 'square', 'share', 'web')$$,
  '42501', NULL,
  'a non-member cannot record shares in a group'
);

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok(
  $$INSERT INTO public.card_shares (group_id, card, format, action, platform)
    VALUES ('20000000-0000-0000-0000-000000004811', 'match', 'square', 'share', 'web')$$,
  '42501', NULL,
  'a visitor cannot record shares'
);

RESET ROLE;

SELECT is(
  (SELECT count(*)::int FROM public.card_shares WHERE group_id = '20000000-0000-0000-0000-000000004811'),
  1,
  'only the member''s share was recorded'
);

SELECT * FROM finish();
ROLLBACK;
