-- Player deletion keeps past match results (MAR-257): the player row becomes
-- an anonymous placeholder hidden from clients, matches stay 2v2, Elo and
-- finished seasons are unchanged, and the placeholder leaves the rankings of
-- the season it was deleted in and every later one.
BEGIN;

SELECT plan(37);

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000011', 'player-creator@example.com'),
  ('10000000-0000-0000-0000-000000000012', 'group-member@example.com'),
  ('10000000-0000-0000-0000-000000000013', 'outsider@example.com'),
  ('10000000-0000-0000-0000-000000000014', 'linked-account@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  (
    '20000000-0000-0000-0000-000000000011',
    'Deletion test group',
    'P',
    'DEL001',
    '10000000-0000-0000-0000-000000000011'
  ),
  (
    '20000000-0000-0000-0000-000000000012',
    'Outsider group',
    'O',
    'DEL002',
    '10000000-0000-0000-0000-000000000013'
  );

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000011', 'admin'),
  ('20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000012', 'member'),
  ('20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000014', 'member'),
  ('20000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000013', 'admin');

-- The target is linked to an account: the link is personal data.
INSERT INTO public.players (id, name, emoji, user_id, created_by, group_id)
VALUES
  ('30000000-0000-0000-0000-000000000011', 'Target player', 'T', '10000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000011', '20000000-0000-0000-0000-000000000011'),
  ('30000000-0000-0000-0000-000000000012', 'Partner', 'P', null, '10000000-0000-0000-0000-000000000012', '20000000-0000-0000-0000-000000000011'),
  ('30000000-0000-0000-0000-000000000013', 'Opponent one', '1', null, '10000000-0000-0000-0000-000000000012', '20000000-0000-0000-0000-000000000011'),
  ('30000000-0000-0000-0000-000000000014', 'Opponent two', '2', null, '10000000-0000-0000-0000-000000000012', '20000000-0000-0000-0000-000000000011');

INSERT INTO public.profiles (id, player_id, display_name)
VALUES ('10000000-0000-0000-0000-000000000014', '30000000-0000-0000-0000-000000000011', 'Linked account');

-- One match a year ago (a finished season) and two in the current quarter.
-- In the current quarter the target wins both and leads alone.
INSERT INTO public.matches (id, date, team1, team2, sets, created_by, group_id)
VALUES
  (
    '40000000-0000-0000-0000-000000000011',
    now() - interval '1 year',
    ARRAY['30000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000012']::uuid[],
    ARRAY['30000000-0000-0000-0000-000000000013', '30000000-0000-0000-0000-000000000014']::uuid[],
    '[{"team1Score": 6, "team2Score": 4}]'::jsonb,
    '10000000-0000-0000-0000-000000000012',
    '20000000-0000-0000-0000-000000000011'
  ),
  (
    '40000000-0000-0000-0000-000000000012',
    now() - interval '2 minutes',
    ARRAY['30000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000012']::uuid[],
    ARRAY['30000000-0000-0000-0000-000000000013', '30000000-0000-0000-0000-000000000014']::uuid[],
    '[{"team1Score": 6, "team2Score": 2}]'::jsonb,
    '10000000-0000-0000-0000-000000000012',
    '20000000-0000-0000-0000-000000000011'
  ),
  (
    '40000000-0000-0000-0000-000000000013',
    now() - interval '1 minute',
    ARRAY['30000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000013']::uuid[],
    ARRAY['30000000-0000-0000-0000-000000000012', '30000000-0000-0000-0000-000000000014']::uuid[],
    '[{"team1Score": 6, "team2Score": 3}]'::jsonb,
    '10000000-0000-0000-0000-000000000012',
    '20000000-0000-0000-0000-000000000011'
  );

INSERT INTO public.match_events (id, match_id, player_id, type, created_by)
VALUES
  ('50000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000011', 'ace', '10000000-0000-0000-0000-000000000011'),
  ('50000000-0000-0000-0000-000000000012', '40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000012', 'magic', '10000000-0000-0000-0000-000000000012');

INSERT INTO public.match_votes (id, match_id, voter_player_id, voted_for_player_id, vote_type)
VALUES
  ('60000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000013', 'mvp'),
  ('60000000-0000-0000-0000-000000000012', '40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000012', '30000000-0000-0000-0000-000000000011', 'mvp'),
  ('60000000-0000-0000-0000-000000000013', '40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000012', '30000000-0000-0000-0000-000000000013', 'jugada_del_partido');

-- Projections before the deletion, to compare with afterwards.
SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000000011');

CREATE TEMP TABLE rating_events_before AS
SELECT match_id, player_id, sequence, team, result, rating_before, rating_after
FROM public.group_rating_events
WHERE group_id = '20000000-0000-0000-0000-000000000011';

CREATE TEMP TABLE standings_before AS
SELECT s.year, s.quarter, s.player_id, s.rank, s.matches, s.wins, s.draws, s.losses,
  s.points, s.games_for, s.games_against
FROM public.group_season_standings AS s
WHERE s.group_id = '20000000-0000-0000-0000-000000000011';

CREATE TEMP TABLE current_quarter AS
SELECT extract(year from q)::smallint AS year, extract(quarter from q)::smallint AS quarter
FROM (SELECT private.season_quarter_start(now(), 'Europe/Madrid') AS q) AS x;

GRANT SELECT ON rating_events_before, standings_before, current_quarter TO authenticated;

-- ------------------------------------------------------------
-- Schema and privileges
-- ------------------------------------------------------------
SELECT has_column('public', 'players', 'deleted_at', 'players record when they were deleted');

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.players', 'DELETE'),
  'authenticated callers cannot bypass the atomic deletion function'
);

SELECT is(
  (
    SELECT count(*)::integer
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'players' AND cmd = 'DELETE'
  ),
  0,
  'players has no direct DELETE policy'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.delete_player_atomic(uuid)', 'EXECUTE'),
  'authenticated callers can execute delete_player_atomic'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.delete_player_atomic(uuid)', 'EXECUTE'),
  'anonymous callers cannot execute delete_player_atomic'
);

SELECT is(
  (SELECT rank FROM standings_before
   WHERE player_id = '30000000-0000-0000-0000-000000000011'
     AND (year, quarter) = (SELECT year, quarter FROM current_quarter)),
  1,
  'before the deletion the target leads the current season'
);

-- ------------------------------------------------------------
-- Authorization
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000012';

SELECT throws_ok(
  $$ SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000011') $$,
  '42501',
  'Player deletion is not allowed',
  'a group member who did not create the player is rejected'
);

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000013';

SELECT throws_ok(
  $$ SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000011') $$,
  '42501',
  'Player deletion is not allowed',
  'a non-member is rejected'
);

SELECT is(
  (SELECT count(*) FROM public.players WHERE group_id = '20000000-0000-0000-0000-000000000011'),
  0::bigint,
  'a non-member cannot read the group''s players'
);

RESET ROLE;

SELECT is(
  (SELECT name FROM public.players WHERE id = '30000000-0000-0000-0000-000000000011'),
  'Target player',
  'rejected attempts leave the player intact'
);

SELECT is(
  (SELECT count(*) FROM public.match_events WHERE player_id = '30000000-0000-0000-0000-000000000011'),
  1::bigint,
  'rejected attempts leave events intact'
);

-- ------------------------------------------------------------
-- A failure part-way rolls everything back
-- ------------------------------------------------------------
CREATE FUNCTION pg_temp.block_test_player_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.id = '30000000-0000-0000-0000-000000000011'::uuid THEN
    RAISE EXCEPTION 'forced player delete failure' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER block_test_player_update
BEFORE UPDATE ON public.players
FOR EACH ROW
EXECUTE FUNCTION pg_temp.block_test_player_update();

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000011';

SELECT throws_ok(
  $$ SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000011') $$,
  'P0001',
  'forced player delete failure',
  'a deletion failure is returned to the caller'
);

RESET ROLE;
DROP TRIGGER block_test_player_update ON public.players;

SELECT is(
  (SELECT row(name, user_id, deleted_at)::text FROM public.players WHERE id = '30000000-0000-0000-0000-000000000011'),
  row('Target player', '10000000-0000-0000-0000-000000000014'::uuid, null::timestamptz)::text,
  'a failed transaction leaves the player intact'
);

SELECT is(
  (
    SELECT count(*) FROM public.match_votes
    WHERE voter_player_id = '30000000-0000-0000-0000-000000000011'
       OR voted_for_player_id = '30000000-0000-0000-0000-000000000011'
  ),
  2::bigint,
  'a failed transaction leaves votes intact'
);

SELECT is(
  (SELECT player_id FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000014'),
  '30000000-0000-0000-0000-000000000011'::uuid,
  'a failed transaction leaves the profile link intact'
);

-- ------------------------------------------------------------
-- An authorized deletion
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000011';

SELECT results_eq(
  $$
    SELECT
      outcome ->> 'player_id',
      (outcome ->> 'updated_matches')::integer,
      (outcome ->> 'kept_matches')::integer
    FROM (
      SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000011') AS outcome
    ) AS deletion
  $$,
  $$ VALUES ('30000000-0000-0000-0000-000000000011'::text, 0, 3) $$,
  'an authorized deletion returns its outcome: no match rewritten, three kept'
);

-- RLS: the placeholder is hidden from every client, the rest of the group is not.
SELECT is(
  (SELECT count(*) FROM public.players WHERE id = '30000000-0000-0000-0000-000000000011'),
  0::bigint,
  'the creator can no longer read the placeholder'
);

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000012';

SELECT is(
  (SELECT count(*) FROM public.players WHERE id = '30000000-0000-0000-0000-000000000011'),
  0::bigint,
  'other members cannot read the placeholder'
);

SELECT is(
  (SELECT count(*) FROM public.players WHERE group_id = '20000000-0000-0000-0000-000000000011'),
  3::bigint,
  'members still read the group''s other players'
);

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000011';

SELECT is_empty(
  $$
    UPDATE public.players SET name = 'Restored', deleted_at = null
    WHERE id = '30000000-0000-0000-0000-000000000011'
    RETURNING id
  $$,
  'the creator cannot update or restore the placeholder'
);

SELECT throws_ok(
  $$
    INSERT INTO public.players (name, emoji, created_by, group_id, deleted_at)
    VALUES ('Ghost', 'G', '10000000-0000-0000-0000-000000000011', '20000000-0000-0000-0000-000000000011', now())
  $$,
  '42501',
  NULL,
  'clients cannot create an already-deleted player'
);

SELECT throws_ok(
  $$ SELECT public.delete_player_atomic('30000000-0000-0000-0000-000000000011') $$,
  '42501',
  'Player deletion is not allowed',
  'a deleted player cannot be deleted again'
);

SELECT is(
  (SELECT team1 FROM public.matches WHERE id = '40000000-0000-0000-0000-000000000011'),
  ARRAY['30000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000012']::uuid[],
  'past matches keep the deleted player''s slot: still 2v2'
);

RESET ROLE;

-- The placeholder holds no personal data.
SELECT results_eq(
  $$
    SELECT name, emoji, user_id, created_by, deleted_at IS NOT NULL
    FROM public.players WHERE id = '30000000-0000-0000-0000-000000000011'
  $$,
  $$ VALUES ('Jugador eliminado'::text, '👤'::text, null::uuid, null::uuid, true) $$,
  'the player row becomes an anonymous placeholder'
);

SELECT is(
  (SELECT player_id FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000014'),
  null::uuid,
  'the linked account no longer points at the player'
);

SELECT is(
  (SELECT count(*) FROM public.match_events WHERE player_id = '30000000-0000-0000-0000-000000000011'),
  0::bigint,
  'the deleted player''s events are removed'
);

SELECT is(
  (SELECT count(*) FROM public.match_events WHERE id = '50000000-0000-0000-0000-000000000012'),
  1::bigint,
  'unrelated match events are preserved'
);

SELECT is(
  (
    SELECT count(*) FROM public.match_votes
    WHERE voter_player_id = '30000000-0000-0000-0000-000000000011'
       OR voted_for_player_id = '30000000-0000-0000-0000-000000000011'
  ),
  0::bigint,
  'votes cast by or for the deleted player are removed'
);

SELECT is(
  (SELECT count(*) FROM public.match_votes WHERE id = '60000000-0000-0000-0000-000000000013'),
  1::bigint,
  'unrelated match votes are preserved'
);

-- ------------------------------------------------------------
-- Projections: Elo and finished seasons unchanged, current season without
-- the placeholder.
-- ------------------------------------------------------------
SELECT set_eq(
  $$
    SELECT match_id, player_id, sequence, team, result, rating_before, rating_after
    FROM public.group_rating_events
    WHERE group_id = '20000000-0000-0000-0000-000000000011'
  $$,
  $$ SELECT * FROM rating_events_before $$,
  'Elo is unchanged for every player, the placeholder included'
);

SELECT is(
  (SELECT eligible_matches FROM public.group_projections WHERE group_id = '20000000-0000-0000-0000-000000000011'),
  3,
  'every match still counts'
);

SELECT set_eq(
  $$
    SELECT s.year, s.quarter, s.player_id, s.rank, s.matches, s.wins, s.draws, s.losses,
      s.points, s.games_for, s.games_against
    FROM public.group_season_standings AS s
    WHERE s.group_id = '20000000-0000-0000-0000-000000000011'
      AND (s.year, s.quarter) <> (SELECT year, quarter FROM current_quarter)
  $$,
  $$
    SELECT * FROM standings_before
    WHERE (year, quarter) <> (SELECT year, quarter FROM current_quarter)
  $$,
  'finished seasons are unchanged, the placeholder''s row included'
);

SELECT is(
  (
    SELECT count(*) FROM public.group_season_standings AS s
    WHERE s.group_id = '20000000-0000-0000-0000-000000000011'
      AND (s.year, s.quarter) <> (SELECT year, quarter FROM current_quarter)
      AND s.player_id = '30000000-0000-0000-0000-000000000011'
  ),
  1::bigint,
  'the placeholder keeps its row in the finished season'
);

SELECT is(
  (
    SELECT count(*) FROM public.group_season_standings AS s
    WHERE s.group_id = '20000000-0000-0000-0000-000000000011'
      AND (s.year, s.quarter) = (SELECT year, quarter FROM current_quarter)
      AND s.player_id = '30000000-0000-0000-0000-000000000011'
  ),
  0::bigint,
  'the placeholder leaves the current season''s ranking'
);

SELECT set_eq(
  $$
    SELECT s.player_id, s.matches, s.wins, s.draws, s.losses, s.points, s.games_for, s.games_against
    FROM public.group_season_standings AS s
    WHERE s.group_id = '20000000-0000-0000-0000-000000000011'
      AND (s.year, s.quarter) = (SELECT year, quarter FROM current_quarter)
  $$,
  $$
    SELECT b.player_id, b.matches, b.wins, b.draws, b.losses, b.points, b.games_for, b.games_against
    FROM standings_before AS b
    WHERE (b.year, b.quarter) = (SELECT year, quarter FROM current_quarter)
      AND b.player_id <> '30000000-0000-0000-0000-000000000011'
  $$,
  'the other players keep their current-season results'
);

SELECT is(
  (
    SELECT min(s.rank) FROM public.group_season_standings AS s
    WHERE s.group_id = '20000000-0000-0000-0000-000000000011'
      AND (s.year, s.quarter) = (SELECT year, quarter FROM current_quarter)
  ),
  1,
  'the current season is re-ranked from 1 without the placeholder'
);

SELECT ok(
  (public.reconcile_group_projections('20000000-0000-0000-0000-000000000011') ->> 'inSync')::boolean,
  'the stored projections match a fresh replay after the deletion'
);

SELECT * FROM finish();
ROLLBACK;
