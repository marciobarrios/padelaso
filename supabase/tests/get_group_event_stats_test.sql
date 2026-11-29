BEGIN;

SELECT plan(16);

-- ------------------------------------------------------------
-- Fixtures: a member, an outsider with their own group, a match in each,
-- events and both vote types.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000071', 'event-stats-member@example.com'),
  ('10000000-0000-0000-0000-000000000072', 'event-stats-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000071', 'Event stats group', 'P', 'EVSTA1', '10000000-0000-0000-0000-000000000071'),
  ('20000000-0000-0000-0000-000000000072', 'Outsider group', 'P', 'EVSTA2', '10000000-0000-0000-0000-000000000072');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000071', '10000000-0000-0000-0000-000000000071', 'member'),
  ('20000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000072', 'member');

INSERT INTO public.players (id, name, emoji, group_id)
VALUES
  ('50000000-0000-0000-0000-000000000071', 'Ana', 'A', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000072', 'Pablo', 'P', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000073', 'Lucia', 'L', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000074', 'Marta', 'M', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000075', 'Oscar', 'O', '20000000-0000-0000-0000-000000000072'),
  ('50000000-0000-0000-0000-000000000076', 'Rosa', 'R', '20000000-0000-0000-0000-000000000072'),
  ('50000000-0000-0000-0000-000000000077', 'Sara', 'S', '20000000-0000-0000-0000-000000000072'),
  ('50000000-0000-0000-0000-000000000078', 'Tomas', 'T', '20000000-0000-0000-0000-000000000072');

INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets)
VALUES
  (
    '60000000-0000-0000-0000-000000000071',
    '20000000-0000-0000-0000-000000000071',
    '10000000-0000-0000-0000-000000000071',
    '2026-11-20T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000072']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000073', '50000000-0000-0000-0000-000000000074']::uuid[],
    '[{"team1Score": 6, "team2Score": 3}]'
  ),
  (
    '60000000-0000-0000-0000-000000000072',
    '20000000-0000-0000-0000-000000000072',
    '10000000-0000-0000-0000-000000000072',
    '2026-11-20T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000075', '50000000-0000-0000-0000-000000000076']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000077', '50000000-0000-0000-0000-000000000078']::uuid[],
    '[{"team1Score": 6, "team2Score": 0}]'
  );

INSERT INTO public.match_events (id, match_id, player_id, type, created_by, created_at)
VALUES
  ('70000000-0000-0000-0000-000000000071', '60000000-0000-0000-0000-000000000071',
   '50000000-0000-0000-0000-000000000071', 'vibora', '10000000-0000-0000-0000-000000000071', '2026-11-20T19:10:00Z'),
  ('70000000-0000-0000-0000-000000000072', '60000000-0000-0000-0000-000000000071',
   '50000000-0000-0000-0000-000000000073', 'ace', '10000000-0000-0000-0000-000000000071', '2026-11-20T19:20:00Z'),
  ('70000000-0000-0000-0000-000000000073', '60000000-0000-0000-0000-000000000072',
   '50000000-0000-0000-0000-000000000075', 'globo', '10000000-0000-0000-0000-000000000072', '2026-11-20T19:10:00Z');

INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type, created_at)
VALUES
  ('60000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000072',
   '50000000-0000-0000-0000-000000000071', 'mvp', '2026-11-20T21:00:00Z'),
  ('60000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000074',
   '50000000-0000-0000-0000-000000000073', 'jugada_del_partido', '2026-11-20T21:05:00Z'),
  ('60000000-0000-0000-0000-000000000072', '50000000-0000-0000-0000-000000000076',
   '50000000-0000-0000-0000-000000000075', 'mvp', '2026-11-20T21:00:00Z');

CREATE FUNCTION pg_temp.act_as(p_user uuid, p_client_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated', 'client_id', p_client_id
  ))::text, true);
$function$;

CREATE FUNCTION pg_temp.stats(p_group uuid)
RETURNS jsonb
LANGUAGE sql
AS $function$
  SELECT public.get_group_event_stats(p_group);
$function$;

-- ------------------------------------------------------------
-- Privileges
-- ------------------------------------------------------------
SELECT ok(
  has_function_privilege('authenticated', 'public.get_group_event_stats(uuid)', 'execute'),
  'signed-in users can call get_group_event_stats'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.get_group_event_stats(uuid)', 'execute'),
  'anonymous callers cannot call get_group_event_stats'
);

SELECT ok(
  (SELECT prosecdef AND provolatile = 's' AND proconfig @> ARRAY['search_path=""']
   FROM pg_proc WHERE oid = 'public.get_group_event_stats(uuid)'::regprocedure),
  'get_group_event_stats is a stable security definer with an empty search_path'
);

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$ SELECT public.get_group_event_stats('20000000-0000-0000-0000-000000000071') $$,
  '42501',
  NULL,
  'the anon role is refused'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"role": "authenticated"}';

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000071') ->> 'code',
  'AUTH_REQUIRED',
  'a request without a user is refused'
);

-- ------------------------------------------------------------
-- A member reads the group's events and votes with an OAuth token.
-- ------------------------------------------------------------
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000071', 'mcp-client');

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000071') ->> 'status',
  'found',
  'a member reads the stats with an OAuth token'
);

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000071') -> 'events',
  jsonb_build_array(
    jsonb_build_object('matchId', '60000000-0000-0000-0000-000000000071',
      'playerId', '50000000-0000-0000-0000-000000000071', 'type', 'vibora'),
    jsonb_build_object('matchId', '60000000-0000-0000-0000-000000000071',
      'playerId', '50000000-0000-0000-0000-000000000073', 'type', 'ace')
  ),
  'events are the group''s own, with only their match, player and type, in recorded order'
);

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000071') -> 'votes',
  jsonb_build_array(
    jsonb_build_object('matchId', '60000000-0000-0000-0000-000000000071',
      'voteType', 'jugada_del_partido', 'votedForPlayerId', '50000000-0000-0000-0000-000000000073'),
    jsonb_build_object('matchId', '60000000-0000-0000-0000-000000000071',
      'voteType', 'mvp', 'votedForPlayerId', '50000000-0000-0000-0000-000000000071')
  ),
  'votes of both types are the group''s own, with only their match, type and voted player, not in casting order'
);

SELECT ok(
  NOT (pg_temp.stats('20000000-0000-0000-0000-000000000071')::text LIKE '%50000000-0000-0000-0000-000000000072%'
    OR pg_temp.stats('20000000-0000-0000-0000-000000000071')::text LIKE '%50000000-0000-0000-0000-000000000074%'
    OR pg_temp.stats('20000000-0000-0000-0000-000000000071')::text LIKE '%voter%'),
  'the answer never says who voted'
);

-- The OAuth token still can't read the tables directly: this function is its only path.
SELECT is((SELECT count(*)::integer FROM public.match_events), 0,
  'the OAuth token still cannot read match_events directly');
SELECT is((SELECT count(*)::integer FROM public.match_votes), 0,
  'the OAuth token still cannot read match_votes directly');

-- ------------------------------------------------------------
-- A group with no events or votes gives empty lists.
-- ------------------------------------------------------------
RESET ROLE;
DELETE FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-000000000071';
DELETE FROM public.match_votes WHERE match_id = '60000000-0000-0000-0000-000000000071';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000071', 'mcp-client');

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000071'),
  '{"status": "found", "events": [], "votes": []}'::jsonb,
  'a group without events or votes gives empty lists'
);

-- ------------------------------------------------------------
-- Not found looks the same for every reason.
-- ------------------------------------------------------------
SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000079') ->> 'code',
  'GROUP_NOT_FOUND',
  'a group that does not exist is not found'
);

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000072') ->> 'code',
  'GROUP_NOT_FOUND',
  'a group the caller is not in is not found'
);

SELECT is(
  pg_temp.stats('20000000-0000-0000-0000-000000000072'),
  pg_temp.stats('20000000-0000-0000-0000-000000000079'),
  'another group and a missing group give the same answer'
);

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000072');

SELECT ok(
  NOT (pg_temp.stats('20000000-0000-0000-0000-000000000071') ?| ARRAY['events', 'votes']),
  'a non-member gets no events or votes, even with the group ID'
);

SELECT * FROM finish();
ROLLBACK;
