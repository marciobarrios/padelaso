-- A new group and its creator's player are one step (MAR-541).
BEGIN;

SELECT plan(8);

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000541', 'creator@example.com'),
  ('10000000-0000-0000-0000-000000000542', 'outsider@example.com');
INSERT INTO public.profiles (id, display_name) VALUES ('10000000-0000-0000-0000-000000000541', 'Creator');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000541';

CREATE TEMP TABLE made AS
SELECT 'first' AS label, g.id
FROM public.create_group_with_player('Jueves', 'J', 'Europe/Madrid', 'creation-541', 'Lucía', 'L') AS g;
GRANT SELECT ON made TO PUBLIC;

SELECT results_eq(
  $$ SELECT p.name, p.emoji, p.user_id, p.created_by, (SELECT player_id FROM public.profiles WHERE id = p.user_id) = p.id
     FROM public.players AS p WHERE p.group_id = (SELECT id FROM made WHERE label = 'first') $$,
  $$ VALUES ('Lucía'::text, 'L'::text, '10000000-0000-0000-0000-000000000541'::uuid, '10000000-0000-0000-0000-000000000541'::uuid, true) $$,
  'the creator gets a player linked to their account, and their profile points to it'
);

-- The reply was lost and the same creation is sent again.
INSERT INTO made
SELECT 'retry', g.id
FROM public.create_group_with_player('Jueves', 'J', 'Europe/Madrid', 'creation-541', 'Lucía', 'L') AS g;

SELECT is(
  (SELECT array[count(DISTINCT made.id), (SELECT count(*) FROM public.players WHERE group_id IN (SELECT id FROM made))] FROM made),
  array[1, 1]::bigint[],
  'a retry returns the same group and makes no second player'
);

-- «Later» made the group but its reply was lost; the creator then gives a name.
INSERT INTO made SELECT 'later', g.id FROM public.create_group('Later', 'T', NULL, 'creation-later') AS g;
INSERT INTO made
SELECT 'then named', g.id
FROM public.create_group_with_player('Later', 'T', NULL, 'creation-later', 'Lucía', 'L') AS g;

SELECT is(
  (SELECT count(*)::integer FROM public.players
   WHERE group_id = (SELECT id FROM made WHERE label = 'later')
     AND (SELECT id FROM made WHERE label = 'later') = (SELECT id FROM made WHERE label = 'then named')),
  1,
  'a name given on a retry adds the player to the group already made'
);

SELECT throws_ok(
  $$ SELECT public.create_group_with_player('No key', 'N', NULL, NULL, 'Lucía', 'L') $$,
  '22004', NULL,
  'a creation without a key is refused, as its retry would make a second group'
);

SELECT throws_ok(
  $$ SELECT public.create_group_with_player('No player', 'N', NULL, 'creation-failed', NULL, 'L') $$,
  '23502', NULL,
  'a player that can''t be saved fails the whole creation'
);
SELECT is(
  (SELECT count(*)::integer FROM public.groups WHERE name = 'No player'),
  0,
  'and leaves no group behind'
);

-- Someone outside the group, even with the creation key, gets a group of their own.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000542';
INSERT INTO made
SELECT 'outsider', g.id FROM public.create_group_with_player('Mine', 'M', NULL, 'creation-541', 'Intruder', 'I') AS g;
RESET ROLE;
SELECT is(
  (SELECT count(*)::integer FROM public.players WHERE group_id = (SELECT id FROM made WHERE label = 'first')),
  1,
  'a non-member cannot add a player to someone else''s group with its creation key'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.create_group_with_player(text, text, text, text, text, text)', 'execute')
  AND NOT has_function_privilege('anon', 'public.create_group_with_player(text, text, text, text, text, text)', 'execute'),
  'create_group_with_player is for signed-in users only'
);

SELECT * FROM finish();
ROLLBACK;
