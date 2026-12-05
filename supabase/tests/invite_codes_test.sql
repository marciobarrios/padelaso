BEGIN;

SELECT plan(25);

INSERT INTO auth.users (id, email)
VALUES
  ('12000000-0000-0000-0000-000000000001', 'admin@example.com'),
  ('12000000-0000-0000-0000-000000000002', 'member@example.com'),
  ('12000000-0000-0000-0000-000000000003', 'outsider@example.com'),
  ('12000000-0000-0000-0000-000000000004', 'guesser@example.com'),
  ('12000000-0000-0000-0000-000000000005', 'friend@example.com');

-- A group from before MAR-311, with one of the oldest hex codes.
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES (
  '22000000-0000-0000-0000-000000000001',
  'Old group',
  '🎾',
  'A1B2C3',
  '12000000-0000-0000-0000-000000000001'
);

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('22000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000001', 'admin'),
  ('22000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000002', 'member');

-- ------------------------------------------------------------
-- The database makes the codes
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000003';

CREATE TEMP TABLE created AS
SELECT 'new' AS label, g.* FROM public.create_group('New group', 'N') AS g;
-- Clients from before MAR-311 still send a code; it is ignored.
INSERT INTO created
SELECT 'legacy', g.* FROM public.create_group('Legacy client', 'L', 'MINE01', 'Europe/Madrid') AS g;

SELECT ok(
  (SELECT bool_and(invite_code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$') FROM created),
  'create_group generates six characters from the unambiguous alphabet'
);

SELECT is(
  (SELECT count(*)::integer FROM created WHERE invite_code = 'MINE01'),
  0,
  'create_group ignores a code sent by the client'
);

SELECT throws_ok(
  $$ INSERT INTO public.groups (name, emoji, invite_code, created_by)
     VALUES ('Direct', 'D', 'DIRECT', '12000000-0000-0000-0000-000000000003') $$,
  '42501',
  NULL,
  'signed-in users cannot insert groups directly'
);

-- A retried creation (lost reply) sends the same key and gets the same group.
CREATE TEMP TABLE retried AS
SELECT 'first' AS label, g.id FROM public.create_group('Retried', 'R', NULL, NULL, 'creation-1') AS g;
INSERT INTO retried
SELECT 'retry', g.id FROM public.create_group('Retried', 'R', NULL, NULL, 'creation-1') AS g;

SELECT is(
  (SELECT count(DISTINCT id)::integer FROM retried),
  1,
  'a retry with the same creation key returns the group the first try made'
);

-- Another account using the same key gets its own group.
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000005';
SELECT ok(
  (SELECT g.created_by FROM public.create_group('Mine', 'M', NULL, NULL, 'creation-1') AS g)
    = '12000000-0000-0000-0000-000000000005',
  'a creation key never returns another account''s group'
);

RESET ROLE;

SELECT ok(
  NOT has_column_privilege('authenticated', 'public.groups', 'invite_code', 'UPDATE')
    AND has_column_privilege('authenticated', 'public.groups', 'name', 'UPDATE'),
  'signed-in users can update group details but not the invite code'
);

-- ------------------------------------------------------------
-- Regenerating the code
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000001';

SELECT throws_ok(
  $$ UPDATE public.groups SET invite_code = 'CHOSEN' WHERE id = '22000000-0000-0000-0000-000000000001' $$,
  '42501',
  NULL,
  'an admin cannot pick the invite code'
);

SELECT lives_ok(
  $$ UPDATE public.groups SET name = 'Renamed' WHERE id = '22000000-0000-0000-0000-000000000001' $$,
  'an admin still renames the group directly'
);

SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000002';
SELECT throws_ok(
  $$ SELECT public.regenerate_group_invite_code('22000000-0000-0000-0000-000000000001') $$,
  '42501',
  'Only group admins can change the invite code',
  'a member who is not an admin cannot regenerate the code'
);

SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000003';
SELECT throws_ok(
  $$ SELECT public.regenerate_group_invite_code('22000000-0000-0000-0000-000000000001') $$,
  '42501',
  'Only group admins can change the invite code',
  'a non-member cannot regenerate the code'
);

RESET ROLE;

SELECT is(
  (SELECT invite_code FROM public.groups WHERE id = '22000000-0000-0000-0000-000000000001'),
  'A1B2C3',
  'refused regenerations leave the code unchanged'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.regenerate_group_invite_code(uuid)', 'EXECUTE'),
  'anonymous callers cannot regenerate codes'
);

-- Existing codes keep working: the friend joins with the old hex code.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000005';

SELECT is(
  public.join_group_by_code('A1B2C3') ->> 'id',
  '22000000-0000-0000-0000-000000000001',
  'an invite code from before MAR-311 still joins its group'
);

SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000001';
CREATE TEMP TABLE regenerated AS
SELECT public.regenerate_group_invite_code('22000000-0000-0000-0000-000000000001') AS code;
GRANT SELECT ON regenerated TO PUBLIC;

SELECT ok(
  (SELECT code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' FROM regenerated)
    AND (SELECT code FROM regenerated) = (SELECT invite_code FROM public.groups WHERE id = '22000000-0000-0000-0000-000000000001'),
  'an admin regenerates the code and gets the new one back'
);

SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000003';
SELECT is(
  public.join_group_by_code('A1B2C3'),
  NULL::jsonb,
  'the replaced code no longer joins'
);

-- ------------------------------------------------------------
-- Join attempts are limited per account
-- ------------------------------------------------------------
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000004';

SELECT is(
  (SELECT count(*)::integer FROM generate_series(1, 10) AS attempt
   WHERE public.join_group_by_code('WRONG' || attempt) IS NULL),
  10,
  'ten wrong codes are each answered with null'
);

SELECT throws_ok(
  format('SELECT public.join_group_by_code(%L)', (SELECT code FROM regenerated)),
  'PT429',
  'Too many invite code attempts',
  'after ten wrong codes in an hour, even a valid code is refused'
);

SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000003';
SELECT is(
  public.join_group_by_code((SELECT code FROM regenerated)) ->> 'id',
  '22000000-0000-0000-0000-000000000001',
  'other accounts are not limited by someone else''s failures'
);

RESET ROLE;

-- An hour later the failures no longer count.
UPDATE private.invite_code_failures
SET failed_at = failed_at - interval '61 minutes'
WHERE subject = 'user:12000000-0000-0000-0000-000000000004';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000004';
SELECT is(
  public.join_group_by_code((SELECT code FROM regenerated)) ->> 'id',
  '22000000-0000-0000-0000-000000000001',
  'the account can join again an hour after its failures'
);

RESET ROLE;

SELECT ok(
  NOT has_table_privilege('authenticated', 'private.invite_code_failures', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'private.invite_code_failures', 'DELETE'),
  'callers cannot read or clear their failed attempts'
);

-- ------------------------------------------------------------
-- Invite previews are limited per visitor
-- ------------------------------------------------------------
-- The web server's service-role requests carry no user.
SET LOCAL request.jwt.claim.sub = '';
SET LOCAL ROLE service_role;

SELECT is(
  (SELECT count(*)::integer FROM generate_series(1, 10) AS attempt
   WHERE NOT EXISTS (SELECT 1 FROM public.get_group_invite_preview('WRONG' || attempt, '198.51.100.7'))),
  10,
  'ten wrong codes in previews find nothing'
);

SELECT throws_ok(
  format('SELECT * FROM public.get_group_invite_preview(%L, %L)', (SELECT code FROM regenerated), '198.51.100.7'),
  'PT429',
  'Too many invite code attempts',
  'after ten wrong codes in an hour, the visitor cannot preview a valid code'
);

SELECT results_eq(
  format('SELECT name FROM public.get_group_invite_preview(%L, %L)', (SELECT code FROM regenerated), '198.51.100.8'),
  $$ VALUES ('Renamed'::text) $$,
  'other visitors still see the preview'
);

RESET ROLE;

-- Signed-in previews (the phone app) count against the account, whatever
-- visitor they claim. The guesser is over the limit again.
INSERT INTO private.invite_code_failures (subject)
SELECT 'user:12000000-0000-0000-0000-000000000004' FROM generate_series(1, 10);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000004';
SELECT throws_ok(
  format('SELECT * FROM public.get_group_invite_preview(%L, %L)', (SELECT code FROM regenerated), '198.51.100.99'),
  'PT429',
  'Too many invite code attempts',
  'a signed-in account over the limit cannot preview, even naming a fresh visitor'
);

SET LOCAL request.jwt.claim.sub = '12000000-0000-0000-0000-000000000003';
SELECT results_eq(
  format('SELECT name FROM public.get_group_invite_preview(%L)', (SELECT code FROM regenerated)),
  $$ VALUES ('Renamed'::text) $$,
  'another signed-in account previews the group'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
