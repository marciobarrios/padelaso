-- A player's link to an account belongs to that account (MAR-380): a client
-- may link a player only to its own account while nobody has it, and unlink
-- only its own account. The creator still edits name and emoji.
BEGIN;

SELECT plan(11);

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000381', 'creator@example.com'),
  ('10000000-0000-0000-0000-000000000382', 'linked@example.com'),
  ('10000000-0000-0000-0000-000000000383', 'claimer@example.com'),
  ('10000000-0000-0000-0000-000000000384', 'outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000381', 'Link guard group', 'L', 'LNK380', '10000000-0000-0000-0000-000000000381');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000381', '10000000-0000-0000-0000-000000000381', 'admin'),
  ('20000000-0000-0000-0000-000000000381', '10000000-0000-0000-0000-000000000382', 'member'),
  ('20000000-0000-0000-0000-000000000381', '10000000-0000-0000-0000-000000000383', 'member');

-- 381 created both players; 382 is linked to the first one.
INSERT INTO public.players (id, name, emoji, user_id, created_by, group_id)
VALUES
  ('30000000-0000-0000-0000-000000000381', 'Linked', 'L', '10000000-0000-0000-0000-000000000382', '10000000-0000-0000-0000-000000000381', '20000000-0000-0000-0000-000000000381'),
  ('30000000-0000-0000-0000-000000000382', 'Free', 'F', null, '10000000-0000-0000-0000-000000000381', '20000000-0000-0000-0000-000000000381');

CREATE FUNCTION pg_temp.linked_user(p_id uuid) RETURNS uuid
LANGUAGE sql AS $$ SELECT user_id FROM public.players WHERE id = p_id $$;

-- ------------------------------------------------------------
-- The creator can't move or clear someone else's link
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000381';

SELECT throws_ok(
  $$ UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000381' WHERE id = '30000000-0000-0000-0000-000000000381' $$,
  '42501', NULL,
  'the creator cannot take a player someone else has linked'
);
SELECT throws_ok(
  $$ UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000383' WHERE id = '30000000-0000-0000-0000-000000000381' $$,
  '42501', NULL,
  'the creator cannot reassign a linked player to another member'
);
SELECT throws_ok(
  $$ UPDATE public.players SET user_id = null WHERE id = '30000000-0000-0000-0000-000000000381' $$,
  '42501', NULL,
  'the creator cannot unlink someone else'
);
SELECT throws_ok(
  $$ UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000383' WHERE id = '30000000-0000-0000-0000-000000000382' $$,
  '42501', NULL,
  'nobody can link a free player to another account'
);
SELECT throws_ok(
  $$ INSERT INTO public.players (name, emoji, user_id, created_by, group_id)
     VALUES ('Planted', 'P', '10000000-0000-0000-0000-000000000383', '10000000-0000-0000-0000-000000000381', '20000000-0000-0000-0000-000000000381') $$,
  '42501', NULL,
  'a new player cannot be created linked to another account'
);

UPDATE public.players SET name = 'Renamed', emoji = 'R' WHERE id = '30000000-0000-0000-0000-000000000381';
RESET ROLE;

SELECT results_eq(
  $$ SELECT name, emoji, user_id FROM public.players WHERE id = '30000000-0000-0000-0000-000000000381' $$,
  $$ VALUES ('Renamed'::text, 'R'::text, '10000000-0000-0000-0000-000000000382'::uuid) $$,
  'the creator still edits name and emoji, and the link stays'
);

-- ------------------------------------------------------------
-- The linked member edits and unlinks; another member claims
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000382';
SELECT lives_ok(
  $$ UPDATE public.players SET name = 'Mine', user_id = '10000000-0000-0000-0000-000000000382' WHERE id = '30000000-0000-0000-0000-000000000381' $$,
  'the linked member edits the player, rewriting its own link'
);
UPDATE public.players SET user_id = null WHERE id = '30000000-0000-0000-0000-000000000381';
RESET ROLE;
SELECT is(pg_temp.linked_user('30000000-0000-0000-0000-000000000381'), NULL, 'the linked member can unlink itself');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000383';
UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000383' WHERE id = '30000000-0000-0000-0000-000000000382';
RESET ROLE;
SELECT is(
  pg_temp.linked_user('30000000-0000-0000-0000-000000000382'),
  '10000000-0000-0000-0000-000000000383'::uuid,
  'a member links a free player to its own account'
);

-- ------------------------------------------------------------
-- A non-member can't link one
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000384';
UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000384' WHERE id = '30000000-0000-0000-0000-000000000381';
RESET ROLE;
SELECT is(pg_temp.linked_user('30000000-0000-0000-0000-000000000381'), NULL, 'a non-member cannot link a player');

-- ------------------------------------------------------------
-- Server-side code still clears links
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000381';
SELECT lives_ok(
  $$ SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000382') $$,
  'deleting a linked player still clears its link'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
