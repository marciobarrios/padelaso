-- MAR-430: two live players in a group can't share a name once spaces,
-- accents and capitals are ignored, the same rule as playerNameProblem in
-- packages/domain/src/players.ts. The apps check it before saving; the
-- database closes the race between two members saving at once.
BEGIN;

SELECT plan(10);

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000431', 'member@example.com'),
  ('10000000-0000-0000-0000-000000000432', 'outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000431', 'Names group', 'N', 'NAM430', '10000000-0000-0000-0000-000000000431'),
  ('20000000-0000-0000-0000-000000000432', 'Other group', 'O', 'NAM431', '10000000-0000-0000-0000-000000000432');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000431', '10000000-0000-0000-0000-000000000431', 'admin'),
  ('20000000-0000-0000-0000-000000000432', '10000000-0000-0000-0000-000000000432', 'admin');

INSERT INTO public.players (id, name, emoji, created_by, group_id)
VALUES ('30000000-0000-0000-0000-000000000431', 'Lucía', 'L', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000431';

SELECT throws_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES ('lucia', 'X', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431') $$,
  '23505', NULL,
  'a member cannot add a second player whose name differs only in accents and capitals'
);
SELECT throws_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES (E' LUCI\u0301A\t', 'X', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431') $$,
  '23505', NULL,
  'spaces at the ends and a decomposed accent do not make the name different'
);
SELECT throws_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES ('Ana   María', 'A', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431'),
            ('ana maria', 'B', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431') $$,
  '23505', NULL,
  'spaces inside the name collapse to one'
);

INSERT INTO public.players (id, name, emoji, created_by, group_id)
VALUES ('30000000-0000-0000-0000-000000000432', 'Lucía M.', 'M', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431');
SELECT throws_ok(
  $$ UPDATE public.players SET name = 'LUCIA' WHERE id = '30000000-0000-0000-0000-000000000432' $$,
  '23505', NULL,
  'a rename cannot take another player''s name'
);
SELECT lives_ok(
  $$ UPDATE public.players SET name = 'Lucía ', emoji = 'Z' WHERE id = '30000000-0000-0000-0000-000000000431' $$,
  'a player keeps its own name when its avatar changes'
);
SELECT lives_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES ('Lucas', 'X', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431') $$,
  'a different name is fine'
);

-- The non-member gets the RLS refusal, not a duplicate error that would tell
-- them the name exists in a group they can't read.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000432';
SELECT throws_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES ('lucia', 'X', '10000000-0000-0000-0000-000000000432', '20000000-0000-0000-0000-000000000431') $$,
  '42501', NULL,
  'a non-member cannot add a player to the group, duplicate name or not'
);
SELECT lives_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES ('Lucía', 'X', '10000000-0000-0000-0000-000000000432', '20000000-0000-0000-0000-000000000432') $$,
  'another group may have a player with the same name'
);
RESET ROLE;

-- Deleted players don't hold their name.
UPDATE public.players SET deleted_at = now() WHERE id = '30000000-0000-0000-0000-000000000431';
SELECT lives_ok(
  $$ INSERT INTO public.players (name, emoji, created_by, group_id)
     VALUES ('lucia', 'X', '10000000-0000-0000-0000-000000000431', '20000000-0000-0000-0000-000000000431') $$,
  'a deleted player''s name can be used again'
);

SELECT ok(
  NOT has_function_privilege('anon', 'private.player_name_key(text)', 'execute'),
  'the name key is not callable by anon'
);

SELECT * FROM finish();
ROLLBACK;
