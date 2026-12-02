BEGIN;

SELECT plan(19);

-- ------------------------------------------------------------
-- Fixtures: a member, an outsider with their own group, a finished match in
-- each. Recording the match replays the group's Elo, standings and awards.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000081', 'competition-member@example.com'),
  ('10000000-0000-0000-0000-000000000082', 'competition-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000081', 'Competition group', 'P', 'COMPE1', '10000000-0000-0000-0000-000000000081'),
  ('20000000-0000-0000-0000-000000000082', 'Outsider group', 'P', 'COMPE2', '10000000-0000-0000-0000-000000000082');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000081', '10000000-0000-0000-0000-000000000081', 'member'),
  ('20000000-0000-0000-0000-000000000082', '10000000-0000-0000-0000-000000000082', 'member');

INSERT INTO public.players (id, name, emoji, group_id)
VALUES
  ('50000000-0000-0000-0000-000000000081', 'Ana', 'A', '20000000-0000-0000-0000-000000000081'),
  ('50000000-0000-0000-0000-000000000082', 'Pablo', 'P', '20000000-0000-0000-0000-000000000081'),
  ('50000000-0000-0000-0000-000000000083', 'Lucia', 'L', '20000000-0000-0000-0000-000000000081'),
  ('50000000-0000-0000-0000-000000000084', 'Marta', 'M', '20000000-0000-0000-0000-000000000081'),
  ('50000000-0000-0000-0000-000000000085', 'Oscar', 'O', '20000000-0000-0000-0000-000000000082'),
  ('50000000-0000-0000-0000-000000000086', 'Rosa', 'R', '20000000-0000-0000-0000-000000000082'),
  ('50000000-0000-0000-0000-000000000087', 'Sara', 'S', '20000000-0000-0000-0000-000000000082'),
  ('50000000-0000-0000-0000-000000000088', 'Tomas', 'T', '20000000-0000-0000-0000-000000000082');

INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets)
VALUES
  (
    '60000000-0000-0000-0000-000000000081',
    '20000000-0000-0000-0000-000000000081',
    '10000000-0000-0000-0000-000000000081',
    '2026-11-20T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000081', '50000000-0000-0000-0000-000000000082']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000083', '50000000-0000-0000-0000-000000000084']::uuid[],
    '[{"team1Score": 6, "team2Score": 3}]'
  ),
  (
    '60000000-0000-0000-0000-000000000082',
    '20000000-0000-0000-0000-000000000082',
    '10000000-0000-0000-0000-000000000082',
    '2026-11-20T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000085', '50000000-0000-0000-0000-000000000086']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000087', '50000000-0000-0000-0000-000000000088']::uuid[],
    '[{"team1Score": 6, "team2Score": 0}]'
  );

-- What the apps read from the tables, in their order (@padelaso/data).
CREATE TEMP TABLE expected AS
SELECT
  (SELECT jsonb_agg(jsonb_build_object(
     'match_id', e.match_id, 'player_id', e.player_id, 'sequence', e.sequence, 'team', e.team,
     'result', e.result, 'actual', e.actual, 'played_at', e.played_at, 'team_rating', e.team_rating,
     'opponent_rating', e.opponent_rating, 'expected', e.expected, 'k', e.k,
     'provisional', e.provisional, 'match_number', e.match_number,
     'rating_before', e.rating_before, 'rating_after', e.rating_after
   ) ORDER BY e.sequence, e.team, e.player_id)
   FROM public.group_rating_events AS e WHERE e.group_id = '20000000-0000-0000-0000-000000000081') AS rating_events,
  (SELECT jsonb_agg(jsonb_build_object(
     'year', s.year, 'quarter', s.quarter, 'player_id', s.player_id, 'rank', s.rank,
     'matches', s.matches, 'wins', s.wins, 'draws', s.draws, 'losses', s.losses, 'points', s.points,
     'games_for', s.games_for, 'games_against', s.games_against
   ) ORDER BY s.year, s.quarter, s.rank, s.player_id)
   FROM public.group_season_standings AS s WHERE s.group_id = '20000000-0000-0000-0000-000000000081') AS standings,
  (SELECT jsonb_agg(jsonb_build_object(
     'year', a.year, 'quarter', a.quarter, 'award', a.award, 'player_id', a.player_id,
     'week_start', a.week_start, 'evidence', a.evidence, 'granted_at', a.granted_at
   ) ORDER BY a.year, a.quarter, a.award, a.player_id, a.week_start)
   FROM public.group_season_awards AS a WHERE a.group_id = '20000000-0000-0000-0000-000000000081') AS awards;
GRANT SELECT ON expected TO authenticated;

CREATE FUNCTION pg_temp.act_as(p_user uuid, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

CREATE FUNCTION pg_temp.competition(p_group uuid)
RETURNS jsonb
LANGUAGE sql
AS $function$
  SELECT public.get_group_competition(p_group);
$function$;

-- ------------------------------------------------------------
-- Privileges
-- ------------------------------------------------------------
SELECT ok(
  has_function_privilege('authenticated', 'public.get_group_competition(uuid)', 'execute'),
  'signed-in users can call get_group_competition'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.get_group_competition(uuid)', 'execute'),
  'anonymous callers cannot call get_group_competition'
);

SELECT ok(
  (SELECT prosecdef AND proconfig @> ARRAY['search_path=""']
   FROM pg_proc WHERE oid = 'public.get_group_competition(uuid)'::regprocedure),
  'get_group_competition is a security definer with an empty search_path'
);

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$ SELECT public.get_group_competition('20000000-0000-0000-0000-000000000081') $$,
  '42501',
  NULL,
  'the anon role is refused'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"role": "authenticated"}';

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') ->> 'code',
  'AUTH_REQUIRED',
  'a request without a user is refused'
);

-- ------------------------------------------------------------
-- A member reads the group's seasons, Elo and awards with an OAuth token.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000081', 'mcp-client');

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') ->> 'status',
  'found',
  'a member reads seasons, Elo and awards with an OAuth token'
);

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'seasons',
  public.get_group_seasons('20000000-0000-0000-0000-000000000081'),
  'seasons are the get_group_seasons payload the apps read'
);

SELECT ok(
  (pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'seasons' -> 'seasons') @>
    '[{"year": 2026, "quarter": 4}]'::jsonb,
  'the quarter of the match is one of the seasons'
);

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'ratingEvents',
  (SELECT rating_events FROM expected),
  'rating events are the stored rating history, in the apps'' order'
);

SELECT is(
  ARRAY(SELECT (e ->> 'rating_after')::numeric
        FROM jsonb_array_elements(pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'ratingEvents') AS e),
  ARRAY[1532, 1532, 1468, 1468]::numeric[],
  'the winners gain and the losers lose 32 in their first calibration match'
);

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'standings',
  (SELECT standings FROM expected),
  'standings are the stored season table, in the apps'' order'
);

SELECT is(
  ARRAY(SELECT (s ->> 'points')::integer
        FROM jsonb_array_elements(pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'standings') AS s),
  ARRAY[3, 3, 1, 1],
  'a win gives 3 season points and a loss 1'
);

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'awards',
  (SELECT awards FROM expected),
  'awards are the stored seasonal awards, in the apps'' order'
);

SELECT ok(
  jsonb_array_length(pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'awards') > 0,
  'the quarter has awards'
);

SELECT ok(
  NOT (pg_temp.competition('20000000-0000-0000-0000-000000000081')::text LIKE '%50000000-0000-0000-0000-000000000085%'),
  'the answer holds nothing from another group'
);

-- An ordinary app session reads the same.
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000081');
SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000081') -> 'standings',
  (SELECT standings FROM expected),
  'an ordinary session reads the same standings'
);

-- ------------------------------------------------------------
-- Not found looks the same for every reason.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000081', 'mcp-client');

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000089') ->> 'code',
  'GROUP_NOT_FOUND',
  'a group that does not exist is not found'
);

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000082') ->> 'code',
  'GROUP_NOT_FOUND',
  'a group the caller is not in is not found'
);

SELECT is(
  pg_temp.competition('20000000-0000-0000-0000-000000000082') - 'message',
  pg_temp.competition('20000000-0000-0000-0000-000000000089') - 'message',
  'another group''s answer reveals nothing more than a missing group''s'
);

SELECT * FROM finish();
ROLLBACK;
