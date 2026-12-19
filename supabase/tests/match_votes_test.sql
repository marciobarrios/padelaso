-- MAR-615: only the players of a match vote in it, and only for one of them.
-- MAR-646: correcting the teams removes the votes by or for a replaced player.
BEGIN;

SELECT plan(16);

-- ------------------------------------------------------------
-- Fixtures: three members of one group with linked players. Ana and Pablo
-- played the match; Jose didn't. An outsider has their own group.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000006151', 'votes-ana@example.com'),
  ('10000000-0000-0000-0000-000000006152', 'votes-pablo@example.com'),
  ('10000000-0000-0000-0000-000000006155', 'votes-jose@example.com'),
  ('10000000-0000-0000-0000-000000006156', 'votes-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000615', 'Votes group', 'V', 'VOT615', '10000000-0000-0000-0000-000000006151'),
  ('20000000-0000-0000-0000-000000000616', 'Other group', 'O', 'VOT616', '10000000-0000-0000-0000-000000006156');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006151', 'member'),
  ('20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006152', 'member'),
  ('20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006155', 'member'),
  ('20000000-0000-0000-0000-000000000616', '10000000-0000-0000-0000-000000006156', 'member');

INSERT INTO public.players (id, name, emoji, group_id, user_id)
VALUES
  ('50000000-0000-0000-0000-000000006151', 'Ana', 'A', '20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006151'),
  ('50000000-0000-0000-0000-000000006152', 'Pablo', 'P', '20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006152'),
  ('50000000-0000-0000-0000-000000006153', 'Lucia', 'L', '20000000-0000-0000-0000-000000000615', null),
  ('50000000-0000-0000-0000-000000006154', 'Marta', 'M', '20000000-0000-0000-0000-000000000615', null),
  ('50000000-0000-0000-0000-000000006155', 'Jose', 'J', '20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006155'),
  ('50000000-0000-0000-0000-000000006156', 'Oscar', 'O', '20000000-0000-0000-0000-000000000616', '10000000-0000-0000-0000-000000006156');

INSERT INTO public.matches (id, group_id, created_by, team1, team2, sets)
VALUES
  ('60000000-0000-0000-0000-000000000615', '20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006151',
   ARRAY['50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006153']::uuid[],
   ARRAY['50000000-0000-0000-0000-000000006152', '50000000-0000-0000-0000-000000006154']::uuid[],
   '[{"team1Score": 6, "team2Score": 3}]'),
  -- Ana didn't play this one.
  ('60000000-0000-0000-0000-000000000616', '20000000-0000-0000-0000-000000000615', '10000000-0000-0000-0000-000000006151',
   ARRAY['50000000-0000-0000-0000-000000006155', '50000000-0000-0000-0000-000000006153']::uuid[],
   ARRAY['50000000-0000-0000-0000-000000006152', '50000000-0000-0000-0000-000000006154']::uuid[],
   '[{"team1Score": 6, "team2Score": 3}]');

-- The write the apps make: cast the vote, or change it.
CREATE FUNCTION pg_temp.vote(p_voter uuid, p_voted_for uuid, p_match uuid DEFAULT '60000000-0000-0000-0000-000000000615')
RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type)
  VALUES (p_match, p_voter, p_voted_for, 'mvp')
  ON CONFLICT (match_id, voter_player_id, vote_type)
  DO UPDATE SET voted_for_player_id = excluded.voted_for_player_id
$$;

SET LOCAL ROLE authenticated;

-- ------------------------------------------------------------
-- Players of the match, one from each team
-- ------------------------------------------------------------
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000006152';
SELECT lives_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006152', '50000000-0000-0000-0000-000000006151') $$,
  'a player of team 2 votes for a player of team 1'
);
SELECT throws_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006152') $$,
  '42501', NULL,
  'a player cannot vote as another player of the match'
);

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000006151';
SELECT throws_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006155') $$,
  '42501', NULL,
  'a new vote for a group player outside the match is refused'
);
SELECT lives_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006153') $$,
  'a player of team 1 votes for their partner'
);
SELECT lives_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006154') $$,
  'a player changes their vote to another player of the match'
);
SELECT throws_ok(
  $$ UPDATE public.match_votes SET voted_for_player_id = '50000000-0000-0000-0000-000000006155'
     WHERE voter_player_id = '50000000-0000-0000-0000-000000006151' $$,
  '42501', NULL,
  'a vote cannot change to a player outside the match'
);
SELECT throws_ok(
  $$ UPDATE public.match_votes SET match_id = '60000000-0000-0000-0000-000000000616'
     WHERE voter_player_id = '50000000-0000-0000-0000-000000006151' $$,
  '42501', NULL,
  'a vote cannot move to a match its voter did not play'
);

-- ------------------------------------------------------------
-- A group member who didn't play, and a non-member
-- ------------------------------------------------------------
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000006155';
SELECT throws_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006155', '50000000-0000-0000-0000-000000006151') $$,
  '42501', NULL,
  'a group member who did not play cannot vote'
);

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000006156';
SELECT throws_ok(
  $$ SELECT pg_temp.vote('50000000-0000-0000-0000-000000006156', '50000000-0000-0000-0000-000000006151') $$,
  '42501', NULL,
  'a non-member cannot vote'
);
SELECT is(
  (SELECT count(*)::integer FROM public.match_votes), 0,
  'a non-member cannot read the votes'
);

RESET ROLE;
SELECT results_eq(
  $$ SELECT voter_player_id, voted_for_player_id FROM public.match_votes
     WHERE match_id = '60000000-0000-0000-0000-000000000615' ORDER BY voter_player_id $$,
  $$ VALUES
    ('50000000-0000-0000-0000-000000006151'::uuid, '50000000-0000-0000-0000-000000006154'::uuid),
    ('50000000-0000-0000-0000-000000006152'::uuid, '50000000-0000-0000-0000-000000006151'::uuid) $$,
  'only the valid votes were saved'
);

-- ------------------------------------------------------------
-- Correcting the teams (MAR-646). Ana voted for Marta, and Pablo for Ana.
-- Jose corrects the match each time: none of the votes are his to delete.
-- ------------------------------------------------------------
CREATE FUNCTION pg_temp.votes()
RETURNS text[]
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(array_agg(voter.name || ' > ' || voted_for.name ORDER BY voter.name), '{}')
  FROM public.match_votes AS vote
  JOIN public.players AS voter ON voter.id = vote.voter_player_id
  JOIN public.players AS voted_for ON voted_for.id = vote.voted_for_player_id
  WHERE vote.match_id = '60000000-0000-0000-0000-000000000615'
$$;

CREATE FUNCTION pg_temp.version()
RETURNS bigint
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT revision FROM native_private.match_state WHERE match_id = '60000000-0000-0000-0000-000000000615'
$$;

SET LOCAL ROLE authenticated;

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000006156';
UPDATE public.matches
SET team2 = ARRAY['50000000-0000-0000-0000-000000006155', '50000000-0000-0000-0000-000000006153']::uuid[]
WHERE id = '60000000-0000-0000-0000-000000000615';
SELECT is(pg_temp.votes(), ARRAY['Ana > Marta', 'Pablo > Ana'],
  'a non-member cannot remove votes by changing the teams');

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000006155';
UPDATE public.matches
SET team1 = ARRAY['50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006154']::uuid[],
    team2 = ARRAY['50000000-0000-0000-0000-000000006152', '50000000-0000-0000-0000-000000006153']::uuid[]
WHERE id = '60000000-0000-0000-0000-000000000615';
SELECT is(pg_temp.votes(), ARRAY['Ana > Marta', 'Pablo > Ana'],
  'the same four players in other pairs keep their votes');

-- update_match (the phone and the assistant): Jose played instead of Marta.
SELECT is(
  public.update_match(jsonb_build_object(
    'groupId', '20000000-0000-0000-0000-000000000615',
    'matchId', '60000000-0000-0000-0000-000000000615',
    'expectedVersion', pg_temp.version(),
    'idempotencyKey', 'votes-team-change',
    'patch', jsonb_build_object(
      'team1', jsonb_build_array('50000000-0000-0000-0000-000000006151', '50000000-0000-0000-0000-000000006155'),
      'team2', jsonb_build_array('50000000-0000-0000-0000-000000006152', '50000000-0000-0000-0000-000000006153')
    )
  )) ->> 'status',
  'updated',
  'update_match replaces a player who has a vote'
);
SELECT is(pg_temp.votes(), ARRAY['Pablo > Ana'],
  'the vote for the replaced player is removed, and the other is kept');

-- A direct write: Marta played instead of Pablo.
UPDATE public.matches
SET team2 = ARRAY['50000000-0000-0000-0000-000000006154', '50000000-0000-0000-0000-000000006153']::uuid[]
WHERE id = '60000000-0000-0000-0000-000000000615';
SELECT is(pg_temp.votes(), '{}'::text[],
  'the vote by the replaced player is removed');

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
