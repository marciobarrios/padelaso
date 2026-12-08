BEGIN;

SELECT plan(14);

-- ------------------------------------------------------------
-- Fixtures: a member's group with three matches in November 2026 and an
-- outsider's group with one. The member is in both groups, so reading one
-- group must leave the other out. Recording a match replays the group's Elo
-- and season standings into public.group_rating_events and
-- public.group_season_standings (MAR-262).
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000000071', 'snapshot-member@example.com'),
  ('10000000-0000-0000-0000-000000000072', 'snapshot-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000000071', 'Snapshot group', 'P', 'SNAPS1', '10000000-0000-0000-0000-000000000071'),
  ('20000000-0000-0000-0000-000000000072', 'Outsider group', 'P', 'SNAPS2', '10000000-0000-0000-0000-000000000072');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-000000000071', '10000000-0000-0000-0000-000000000071', 'member'),
  ('20000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000071', 'member'),
  ('20000000-0000-0000-0000-000000000072', '10000000-0000-0000-0000-000000000072', 'member');

INSERT INTO public.players (id, name, emoji, group_id)
VALUES
  ('50000000-0000-0000-0000-000000000071', 'Ana', 'A', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000072', 'Pablo', 'P', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000073', 'Lucia', 'L', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000074', 'Marta', 'M', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000075', 'Eva', 'E', '20000000-0000-0000-0000-000000000071'),
  ('50000000-0000-0000-0000-000000000076', 'Oscar', 'O', '20000000-0000-0000-0000-000000000072'),
  ('50000000-0000-0000-0000-000000000077', 'Rosa', 'R', '20000000-0000-0000-0000-000000000072'),
  ('50000000-0000-0000-0000-000000000078', 'Sara', 'S', '20000000-0000-0000-0000-000000000072'),
  ('50000000-0000-0000-0000-000000000079', 'Tomas', 'T', '20000000-0000-0000-0000-000000000072');

INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets)
VALUES
  (
    '60000000-0000-0000-0000-000000000071', '20000000-0000-0000-0000-000000000071',
    '10000000-0000-0000-0000-000000000071', '2026-11-01T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000072']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000073', '50000000-0000-0000-0000-000000000074']::uuid[],
    '[{"team1Score": 6, "team2Score": 3}]'
  ),
  (
    '60000000-0000-0000-0000-000000000072', '20000000-0000-0000-0000-000000000071',
    '10000000-0000-0000-0000-000000000071', '2026-11-10T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000073']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000072', '50000000-0000-0000-0000-000000000074']::uuid[],
    '[{"team1Score": 6, "team2Score": 4}]'
  ),
  (
    '60000000-0000-0000-0000-000000000073', '20000000-0000-0000-0000-000000000071',
    '10000000-0000-0000-0000-000000000071', '2026-11-20T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000075']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000072', '50000000-0000-0000-0000-000000000073']::uuid[],
    '[{"team1Score": 6, "team2Score": 2}]'
  ),
  (
    '60000000-0000-0000-0000-000000000074', '20000000-0000-0000-0000-000000000072',
    '10000000-0000-0000-0000-000000000072', '2026-11-05T19:00:00Z',
    ARRAY['50000000-0000-0000-0000-000000000076', '50000000-0000-0000-0000-000000000077']::uuid[],
    ARRAY['50000000-0000-0000-0000-000000000078', '50000000-0000-0000-0000-000000000079']::uuid[],
    '[{"team1Score": 6, "team2Score": 0}]'
  );

CREATE FUNCTION pg_temp.act_as(p_user uuid)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated'
  )::text, true);
$function$;

-- ------------------------------------------------------------
-- Privileges
-- ------------------------------------------------------------
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_group_rating_events(uuid)', 'execute'),
  'anon cannot execute get_group_rating_events'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.get_group_season_standings(uuid)', 'execute'),
  'anon cannot execute get_group_season_standings'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.get_group_rating_events(uuid)', 'execute')
  AND has_function_privilege('authenticated', 'public.get_group_season_standings(uuid)', 'execute'),
  'authenticated can execute both reads'
);
SELECT is(
  (SELECT bool_or(p.prosecdef) FROM pg_catalog.pg_proc AS p
   WHERE p.oid IN ('public.get_group_rating_events(uuid)'::regprocedure, 'public.get_group_season_standings(uuid)'::regprocedure)),
  false,
  'both reads run as the caller, under RLS'
);
SELECT is(
  (SELECT count(*)::int FROM pg_catalog.pg_proc AS p
   WHERE p.oid IN ('public.get_group_rating_events(uuid)'::regprocedure, 'public.get_group_season_standings(uuid)'::regprocedure)
     AND p.provolatile = 's'),
  2,
  'both reads are stable: one statement, one snapshot'
);

-- ------------------------------------------------------------
-- A member
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000071');

SELECT is(
  jsonb_array_length(public.get_group_rating_events('20000000-0000-0000-0000-000000000071')),
  12,
  'a member reads every rating event of the group (four per match) and none of the other group'
);

SELECT is(
  (SELECT array_agg(array[(e ->> 'sequence'), (e ->> 'team'), (e ->> 'player_id')] ORDER BY ord)
   FROM jsonb_array_elements(public.get_group_rating_events('20000000-0000-0000-0000-000000000071'))
     WITH ORDINALITY AS t(e, ord)),
  (SELECT array_agg(array[e.sequence::text, e.team::text, e.player_id::text] ORDER BY e.sequence, e.team, e.player_id)
   FROM public.group_rating_events AS e WHERE e.group_id = '20000000-0000-0000-0000-000000000071'),
  'rating events come in replay order: sequence, team, player id'
);

SELECT ok(
  (SELECT bool_and(e ? 'match_id' AND e ? 'rating_after' AND e ? 'played_at'
     AND NOT e ? 'group_id' AND NOT e ? 'projection_version')
   FROM jsonb_array_elements(public.get_group_rating_events('20000000-0000-0000-0000-000000000071')) AS e),
  'each rating event carries the columns getGroupElo reads, without bookkeeping columns'
);

SELECT is(
  jsonb_array_length(public.get_group_season_standings('20000000-0000-0000-0000-000000000071')),
  (SELECT count(*)::int FROM public.group_season_standings WHERE group_id = '20000000-0000-0000-0000-000000000071'),
  'a member reads every standing of the group'
);

SELECT is(
  jsonb_array_length(public.get_group_season_standings('20000000-0000-0000-0000-000000000071')),
  5,
  'the five players of the group each have a Q4 2026 standing, none of the other group'
);

SELECT is(
  (SELECT array_agg(array[(s ->> 'year'), (s ->> 'quarter'), (s ->> 'rank'), (s ->> 'player_id')] ORDER BY ord)
   FROM jsonb_array_elements(public.get_group_season_standings('20000000-0000-0000-0000-000000000071'))
     WITH ORDINALITY AS t(s, ord)),
  (SELECT array_agg(array[s.year::text, s.quarter::text, s.rank::text, s.player_id::text]
     ORDER BY s.year, s.quarter, s.rank, s.player_id)
   FROM public.group_season_standings AS s WHERE s.group_id = '20000000-0000-0000-0000-000000000071'),
  'standings come by quarter, rank, then player id'
);

SELECT ok(
  (SELECT bool_and(s ? 'points' AND s ? 'games_for' AND NOT s ? 'group_id'
     AND NOT s ? 'projection_version' AND NOT s ? 'rule_version')
   FROM jsonb_array_elements(public.get_group_season_standings('20000000-0000-0000-0000-000000000071')) AS s),
  'each standing carries the columns getGroupSeasonStandings reads, without bookkeeping columns'
);

-- ------------------------------------------------------------
-- The outsider
-- ------------------------------------------------------------
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000072');

SELECT is(
  public.get_group_rating_events('20000000-0000-0000-0000-000000000071'),
  '[]'::jsonb,
  'a non-member cannot read the group''s rating events'
);
SELECT is(
  public.get_group_season_standings('20000000-0000-0000-0000-000000000071'),
  '[]'::jsonb,
  'a non-member cannot read the group''s standings'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
