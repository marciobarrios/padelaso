-- MAR-309: a personal invite links the friend who joins with it to one
-- player, once. Used, linked-another-way, deleted-player and regenerated-code
-- tokens fall back to a plain group join.
BEGIN;

SELECT plan(24);

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000391', 'organiser@example.com'),
  ('10000000-0000-0000-0000-000000000392', 'juan@example.com'),
  ('10000000-0000-0000-0000-000000000393', 'second@example.com'),
  ('10000000-0000-0000-0000-000000000394', 'outsider@example.com'),
  ('10000000-0000-0000-0000-000000000395', 'other-way@example.com'),
  ('10000000-0000-0000-0000-000000000396', 'late@example.com'),
  ('10000000-0000-0000-0000-000000000397', 'lucia@example.com');

INSERT INTO public.profiles (id, display_name)
VALUES
  ('10000000-0000-0000-0000-000000000391', 'Organiser profile'),
  ('10000000-0000-0000-0000-000000000392', 'Juan profile');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000391', 'Los del jueves', 'J', 'PIN391', '10000000-0000-0000-0000-000000000391'),
  ('20000000-0000-0000-0000-000000000392', 'Other group', 'O', 'PIN392', '10000000-0000-0000-0000-000000000394');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000391', '10000000-0000-0000-0000-000000000391', 'admin'),
  ('20000000-0000-0000-0000-000000000391', '10000000-0000-0000-0000-000000000397', 'member'),
  ('20000000-0000-0000-0000-000000000392', '10000000-0000-0000-0000-000000000394', 'admin');

INSERT INTO public.players (id, name, emoji, user_id, created_by, group_id)
VALUES
  ('30000000-0000-0000-0000-000000000391', 'Marcio', 'M', '10000000-0000-0000-0000-000000000391', '10000000-0000-0000-0000-000000000391', '20000000-0000-0000-0000-000000000391'),
  ('30000000-0000-0000-0000-000000000392', 'Juan', 'J', null, '10000000-0000-0000-0000-000000000391', '20000000-0000-0000-0000-000000000391'),
  ('30000000-0000-0000-0000-000000000393', 'Linked later', 'L', null, '10000000-0000-0000-0000-000000000391', '20000000-0000-0000-0000-000000000391'),
  ('30000000-0000-0000-0000-000000000394', 'Deleted', 'D', null, '10000000-0000-0000-0000-000000000391', '20000000-0000-0000-0000-000000000391'),
  ('30000000-0000-0000-0000-000000000395', 'Code changes', 'C', null, '10000000-0000-0000-0000-000000000391', '20000000-0000-0000-0000-000000000391'),
  ('30000000-0000-0000-0000-000000000397', 'Lucía', 'L', '10000000-0000-0000-0000-000000000397', '10000000-0000-0000-0000-000000000397', '20000000-0000-0000-0000-000000000391');

CREATE FUNCTION pg_temp.as_user(uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', uid::text, true);
$$;
CREATE FUNCTION pg_temp.linked_user(p_id uuid) RETURNS uuid
LANGUAGE sql AS $$ SELECT user_id FROM public.players WHERE id = p_id $$;

-- ------------------------------------------------------------
-- Making invites
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000391');

CREATE TEMP TABLE tokens (player text PRIMARY KEY, token text) ON COMMIT DROP;
GRANT ALL ON tokens TO authenticated;
INSERT INTO tokens VALUES
  ('juan', public.create_player_invite('30000000-0000-0000-0000-000000000392') ->> 'token'),
  ('linked_later', public.create_player_invite('30000000-0000-0000-0000-000000000393') ->> 'token'),
  ('deleted', public.create_player_invite('30000000-0000-0000-0000-000000000394') ->> 'token'),
  ('code_changes', public.create_player_invite('30000000-0000-0000-0000-000000000395') ->> 'token');

SELECT matches(
  (SELECT token FROM tokens WHERE player = 'juan'), '^[0-9a-f]{32}$',
  'a personal invite token is 128 random bits'
);
SELECT is(
  public.create_player_invite('30000000-0000-0000-0000-000000000392'),
  jsonb_build_object('token', (SELECT token FROM tokens WHERE player = 'juan'), 'invite_code', 'PIN391'),
  'sending the invite again sends the same link, with the group''s code'
);
SELECT throws_ok(
  $$ SELECT public.create_player_invite('30000000-0000-0000-0000-000000000391') $$,
  '23505', NULL,
  'a player that already has an account gets no personal invite'
);

SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000397');
INSERT INTO tokens VALUES
  ('juan_from_lucia', public.create_player_invite('30000000-0000-0000-0000-000000000392') ->> 'token');
SELECT results_eq(
  $$ SELECT invite.player_name, invite.inviter_name,
            (SELECT token FROM tokens WHERE player = 'juan_from_lucia') <> (SELECT token FROM tokens WHERE player = 'juan')
     FROM public.get_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'juan_from_lucia')) AS invite $$,
  $$ VALUES ('Juan', 'Lucía', true) $$,
  'another member''s invite for the same player is their own link and names them'
);

SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000394');
SELECT throws_ok(
  $$ SELECT public.create_player_invite('30000000-0000-0000-0000-000000000392') $$,
  'P0002', NULL,
  'a non-member cannot make a personal invite for the group''s player'
);
SELECT throws_ok(
  $$ SELECT * FROM private.player_invites $$,
  '42501', NULL,
  'members cannot read the invite tokens'
);

-- ------------------------------------------------------------
-- What the link shows
-- ------------------------------------------------------------
SELECT results_eq(
  $$ SELECT player_name, inviter_name
     FROM public.get_player_invite('pin391', (SELECT token FROM tokens WHERE player = 'juan')) $$,
  $$ VALUES ('Juan', 'Marcio') $$,
  'the personal invite names the player and the inviter''s player'
);
SELECT is_empty(
  $$ SELECT * FROM public.get_player_invite('PIN392', (SELECT token FROM tokens WHERE player = 'juan')) $$,
  'a token shows nothing with another group''s code'
);
SELECT is_empty(
  $$ SELECT * FROM public.get_player_invite('PIN391', repeat('0', 32)) $$,
  'an unknown token shows nothing'
);
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok(
  $$ SELECT * FROM public.get_player_invite('PIN391', 'x') $$,
  '42501', NULL,
  'the anon key cannot read personal invites'
);
RESET ROLE;

-- ------------------------------------------------------------
-- Joining links exactly that player, once
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000392');
SELECT is(
  public.join_group_by_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'juan')) ->> 'linked_player_id',
  '30000000-0000-0000-0000-000000000392',
  'joining with the personal link links that player'
);
RESET ROLE;
SELECT results_eq(
  $$ SELECT pg_temp.linked_user('30000000-0000-0000-0000-000000000392'),
            (SELECT player_id FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000392'),
            (SELECT role FROM public.group_members
             WHERE group_id = '20000000-0000-0000-0000-000000000391'
               AND user_id = '10000000-0000-0000-0000-000000000392') $$,
  $$ VALUES ('10000000-0000-0000-0000-000000000392'::uuid, '30000000-0000-0000-0000-000000000392'::uuid, 'member'::text) $$,
  'the player, the profile and the membership all point at the new member'
);

SET LOCAL ROLE authenticated;
SELECT is_empty(
  $$ SELECT * FROM public.get_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'juan')) $$,
  'a used personal link shows as a plain group invite'
);
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000393');
SELECT is(
  public.join_group_by_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'juan')) ->> 'linked_player_id',
  NULL,
  'a used personal link links nobody'
);
RESET ROLE;
SELECT results_eq(
  $$ SELECT pg_temp.linked_user('30000000-0000-0000-0000-000000000392'),
            (SELECT count(*) FROM public.group_members
             WHERE group_id = '20000000-0000-0000-0000-000000000391'
               AND user_id = '10000000-0000-0000-0000-000000000393') $$,
  $$ VALUES ('10000000-0000-0000-0000-000000000392'::uuid, 1::bigint) $$,
  'a used personal link joins like the group link and leaves the player with its first account'
);

-- ------------------------------------------------------------
-- Linked another way, deleted, or regenerated code: no linking
-- ------------------------------------------------------------
UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000395'
WHERE id = '30000000-0000-0000-0000-000000000393';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000396');
SELECT is(
  public.join_group_by_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'linked_later')) ->> 'linked_player_id',
  NULL,
  'a personal link for a player linked another way links nobody'
);
RESET ROLE;

-- 396 is a member now but has no player; the tokens below still can't link them.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000391');
SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000394');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000396');
SELECT results_eq(
  $$ SELECT (SELECT count(*) FROM public.get_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'deleted'))),
            public.join_group_by_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'deleted'))
              ->> 'linked_player_id' $$,
  $$ VALUES (0::bigint, NULL::text) $$,
  'a deleted player''s personal link shows and links nothing'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000391');
CREATE TEMP TABLE new_code ON COMMIT DROP AS
  SELECT public.regenerate_group_invite_code('20000000-0000-0000-0000-000000000391') AS code;
SELECT is_empty(
  $$ SELECT * FROM public.get_player_invite((SELECT code FROM new_code), (SELECT token FROM tokens WHERE player = 'code_changes')) $$,
  'after the code is regenerated, the old token shows nothing even with the new code'
);
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000396');
SELECT is(
  public.join_group_by_player_invite((SELECT code FROM new_code), (SELECT token FROM tokens WHERE player = 'code_changes')) ->> 'linked_player_id',
  NULL,
  'after the code is regenerated, the old token links nobody'
);
SELECT is(
  public.join_group_by_player_invite('PIN391', (SELECT token FROM tokens WHERE player = 'code_changes')),
  NULL,
  'the old code no longer joins at all'
);
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000391');
INSERT INTO tokens VALUES
  ('code_changed', public.create_player_invite('30000000-0000-0000-0000-000000000395') ->> 'token');
SELECT isnt(
  (SELECT token FROM tokens WHERE player = 'code_changed'),
  (SELECT token FROM tokens WHERE player = 'code_changes'),
  'a new invite after the code changes gets a new token'
);
RESET ROLE;

SELECT is(
  pg_temp.linked_user('30000000-0000-0000-0000-000000000395'),
  NULL,
  'the player stays free after the retired token was tried'
);

-- MAR-407: linked another way, then unlinked. The older personal link stays
-- retired.
UPDATE public.players SET user_id = '10000000-0000-0000-0000-000000000393'
WHERE id = '30000000-0000-0000-0000-000000000395';
UPDATE public.players SET user_id = NULL
WHERE id = '30000000-0000-0000-0000-000000000395';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000396');
SELECT results_eq(
  $$ SELECT (SELECT count(*) FROM public.get_player_invite((SELECT code FROM new_code), (SELECT token FROM tokens WHERE player = 'code_changed'))),
            public.join_group_by_player_invite((SELECT code FROM new_code), (SELECT token FROM tokens WHERE player = 'code_changed'))
              ->> 'linked_player_id' $$,
  $$ VALUES (0::bigint, NULL::text) $$,
  'a personal link for a player linked another way, then unlinked, shows and links nothing'
);
RESET ROLE;

-- MAR-641: 396 joined earlier without choosing a player; a fresh personal link
-- still links them.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000391');
INSERT INTO tokens VALUES
  ('claimed', public.create_player_invite('30000000-0000-0000-0000-000000000395') ->> 'token');
SELECT pg_temp.as_user('10000000-0000-0000-0000-000000000396');
SELECT is(
  public.join_group_by_player_invite((SELECT code FROM new_code), (SELECT token FROM tokens WHERE player = 'claimed')) ->> 'linked_player_id',
  '30000000-0000-0000-0000-000000000395',
  'a member with no player claims the link''s one'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
