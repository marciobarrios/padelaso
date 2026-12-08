-- MAR-425: a direct write from a client can't put a deleted player or another
-- group's player into a match or an event.
BEGIN;

SELECT plan(15);

-- ------------------------------------------------------------
-- Fixtures: a member of one group, an outsider with their own group, five
-- active players and two deleted placeholders in the first group, one player in
-- the second. The past match has the placeholder on team 1.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000425', 'guard-member@example.com'),
  ('10000000-0000-0000-0000-000000000426', 'guard-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000425', 'Guard group', 'G', 'GRD425', '10000000-0000-0000-0000-000000000425'),
  ('20000000-0000-0000-0000-000000000426', 'Other group', 'O', 'GRD426', '10000000-0000-0000-0000-000000000426');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000425', '10000000-0000-0000-0000-000000000425', 'member'),
  ('20000000-0000-0000-0000-000000000426', '10000000-0000-0000-0000-000000000426', 'member');

INSERT INTO public.players (id, name, emoji, group_id, deleted_at)
VALUES
  ('50000000-0000-0000-0000-000000000421', 'Ana', 'A', '20000000-0000-0000-0000-000000000425', null),
  ('50000000-0000-0000-0000-000000000422', 'Pablo', 'P', '20000000-0000-0000-0000-000000000425', null),
  ('50000000-0000-0000-0000-000000000423', 'Lucia', 'L', '20000000-0000-0000-0000-000000000425', null),
  ('50000000-0000-0000-0000-000000000424', 'Marta', 'M', '20000000-0000-0000-0000-000000000425', null),
  ('50000000-0000-0000-0000-000000000425', 'Jose', 'J', '20000000-0000-0000-0000-000000000425', null),
  ('50000000-0000-0000-0000-0000000004de', 'Jugador eliminado', '👤', '20000000-0000-0000-0000-000000000425', now()),
  ('50000000-0000-0000-0000-0000000004df', 'Jugador eliminado', '👤', '20000000-0000-0000-0000-000000000425', now()),
  ('50000000-0000-0000-0000-000000000426', 'Oscar', 'O', '20000000-0000-0000-0000-000000000426', null);

INSERT INTO public.matches (id, group_id, created_by, team1, team2, sets)
VALUES (
  '60000000-0000-0000-0000-000000000425',
  '20000000-0000-0000-0000-000000000425',
  '10000000-0000-0000-0000-000000000425',
  ARRAY['50000000-0000-0000-0000-000000000421', '50000000-0000-0000-0000-0000000004de']::uuid[],
  ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-000000000424']::uuid[],
  '[{"team1Score": 6, "team2Score": 3}]'
);

-- A new match for the member's group with the given teams.
CREATE FUNCTION pg_temp.new_match(p_team1 uuid[], p_team2 uuid[]) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.matches (group_id, created_by, team1, team2, sets)
  VALUES ('20000000-0000-0000-0000-000000000425', '10000000-0000-0000-0000-000000000425',
          p_team1, p_team2, '[{"team1Score": 6, "team2Score": 3}]')
$$;

CREATE FUNCTION pg_temp.new_event(p_player uuid) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.match_events (match_id, player_id, type, created_by)
  VALUES ('60000000-0000-0000-0000-000000000425', p_player, 'ace', '10000000-0000-0000-0000-000000000425')
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000425';

-- ------------------------------------------------------------
-- New matches
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ SELECT pg_temp.new_match(
       ARRAY['50000000-0000-0000-0000-000000000421', '50000000-0000-0000-0000-000000000422']::uuid[],
       ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-000000000424']::uuid[]) $$,
  'a member records a match with four active players of the group'
);
SELECT throws_ok(
  $$ SELECT pg_temp.new_match(
       ARRAY['50000000-0000-0000-0000-000000000421', '50000000-0000-0000-0000-000000000426']::uuid[],
       ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-000000000424']::uuid[]) $$,
  '42501', NULL,
  'a new match cannot hold a player of another group'
);
SELECT throws_ok(
  $$ SELECT pg_temp.new_match(
       ARRAY['50000000-0000-0000-0000-000000000421', '50000000-0000-0000-0000-000000000422']::uuid[],
       ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-0000000004de']::uuid[]) $$,
  '42501', NULL,
  'a new match cannot hold a deleted player'
);
SELECT throws_ok(
  $$ SELECT pg_temp.new_match(
       ARRAY['50000000-0000-0000-0000-000000000421', '50000000-0000-0000-0000-000000000422']::uuid[],
       ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-0000000004ff']::uuid[]) $$,
  '42501', NULL,
  'a new match cannot hold an unknown player id'
);

-- ------------------------------------------------------------
-- Editing the past match that keeps a deleted player
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 4}]'
     WHERE id = '60000000-0000-0000-0000-000000000425' $$,
  'the score of a match with a deleted player can still be edited'
);
SELECT lives_ok(
  $$ UPDATE public.matches
     SET team2 = ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-000000000425']::uuid[]
     WHERE id = '60000000-0000-0000-0000-000000000425' $$,
  'a team change may keep the deleted player on the team they played for'
);
SELECT throws_ok(
  $$ UPDATE public.matches
     SET team1 = ARRAY['50000000-0000-0000-0000-000000000421', '50000000-0000-0000-0000-000000000423']::uuid[],
         team2 = ARRAY['50000000-0000-0000-0000-0000000004de', '50000000-0000-0000-0000-000000000425']::uuid[]
     WHERE id = '60000000-0000-0000-0000-000000000425' $$,
  '42501', NULL,
  'a deleted player cannot move to the other team'
);
SELECT throws_ok(
  $$ UPDATE public.matches
     SET team2 = ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-000000000426']::uuid[]
     WHERE id = '60000000-0000-0000-0000-000000000425' $$,
  '42501', NULL,
  'a team change cannot bring in a player of another group'
);
SELECT throws_ok(
  $$ UPDATE public.matches
     SET team2 = ARRAY['50000000-0000-0000-0000-000000000423', '50000000-0000-0000-0000-0000000004df']::uuid[]
     WHERE id = '60000000-0000-0000-0000-000000000425' $$,
  '42501', NULL,
  'a team change cannot bring in a deleted player who did not play the match'
);

-- ------------------------------------------------------------
-- Events
-- ------------------------------------------------------------
SELECT lives_ok(
  $$ SELECT pg_temp.new_event('50000000-0000-0000-0000-000000000421') $$,
  'a member adds an event for one of the match''s players'
);
SELECT throws_ok(
  $$ SELECT pg_temp.new_event('50000000-0000-0000-0000-0000000004de') $$,
  '42501', NULL,
  'an event cannot go to a deleted player, even one on the match'
);
SELECT throws_ok(
  $$ SELECT pg_temp.new_event('50000000-0000-0000-0000-000000000422') $$,
  '42501', NULL,
  'an event cannot go to a group player who is not in the match'
);
SELECT throws_ok(
  $$ SELECT pg_temp.new_event('50000000-0000-0000-0000-000000000426') $$,
  '42501', NULL,
  'an event cannot go to a player of another group'
);

-- ------------------------------------------------------------
-- A non-member still can't write to the group's match
-- ------------------------------------------------------------
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000426';

SELECT throws_ok(
  $$ INSERT INTO public.match_events (match_id, player_id, type, created_by)
     VALUES ('60000000-0000-0000-0000-000000000425', '50000000-0000-0000-0000-000000000421', 'ace',
             '10000000-0000-0000-0000-000000000426') $$,
  '42501', NULL,
  'a non-member cannot add an event to the group''s match'
);

RESET ROLE;

SELECT is(
  (SELECT count(*)::integer FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-000000000425'),
  1,
  'only the valid event was saved'
);

SELECT * FROM finish();
ROLLBACK;
