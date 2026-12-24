BEGIN;

SELECT plan(9);

-- MAR-779: once a season's matches reach its stored goal, everyone who played
-- it holds 'challenge_met'. A correction grants or withdraws it, in a closed
-- season as a new snapshot version, and deleted players drop out of it.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000007791', 'challenge-award-member@example.com'),
  ('10000000-0000-0000-0000-000000007792', 'challenge-award-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by, timezone)
VALUES ('20000000-0000-0000-0000-000000007791', 'Challenge award group', 'C', 'CHAW01', '10000000-0000-0000-0000-000000007791', 'UTC');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000007791', '10000000-0000-0000-0000-000000007791', 'admin');

CREATE FUNCTION pg_temp.p(n int) RETURNS uuid LANGUAGE sql AS $function$
  SELECT format('50000000-0000-0000-0000-%s', lpad((7790 + n)::text, 12, '0'))::uuid;
$function$;

INSERT INTO public.players (id, group_id, name, emoji, created_by)
SELECT pg_temp.p(n), '20000000-0000-0000-0000-000000007791', 'Player ' || n, 'P', '10000000-0000-0000-0000-000000007791'
FROM generate_series(1, 6) AS n;

CREATE FUNCTION pg_temp.play(n int, p_at timestamptz, a int, b int, c int, d int) RETURNS void LANGUAGE sql AS $function$
  INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets, finished_at)
  VALUES (format('60000000-0000-0000-0000-%s', lpad((7790 + n)::text, 12, '0'))::uuid,
    '20000000-0000-0000-0000-000000007791', '10000000-0000-0000-0000-000000007791', p_at,
    ARRAY[pg_temp.p(a), pg_temp.p(b)], ARRAY[pg_temp.p(c), pg_temp.p(d)], '[{"team1Score":6,"team2Score":3}]', p_at);
$function$;

-- Holders of the award in the quarter p_at falls in, as player numbers.
CREATE FUNCTION pg_temp.holders(p_at timestamptz) RETURNS int[] LANGUAGE sql AS $function$
  SELECT coalesce(array_agg(right(player_id::text, 4)::int - 7790 ORDER BY player_id), '{}')
  FROM public.group_season_awards
  WHERE group_id = '20000000-0000-0000-0000-000000007791' AND award = 'challenge_met'
    AND make_date(year, quarter * 3 - 2, 1) = date_trunc('quarter', p_at AT TIME ZONE 'UTC')::date;
$function$;

CREATE FUNCTION pg_temp.store_goal(p_at timestamptz, p_goal int) RETURNS void LANGUAGE sql AS $function$
  INSERT INTO public.group_season_challenges (group_id, year, quarter, goal)
  SELECT group_id, year, quarter, p_goal FROM public.group_seasons
  WHERE group_id = '20000000-0000-0000-0000-000000007791' AND starts_on = date_trunc('quarter', p_at AT TIME ZONE 'UTC')::date;
$function$;

-- ------------------------------------------------------------
-- The current season
-- ------------------------------------------------------------
SELECT pg_temp.play(1, now(), 1, 2, 3, 4);
SELECT pg_temp.play(2, now(), 1, 2, 3, 5);
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000007791');

-- A member's first read stores the goal, already met.
SELECT set_config('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000007791","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.store_goal(now(), 2);
SELECT is(pg_temp.holders(now()), ARRAY[1, 2, 3, 4, 5], 'storing a goal already met grants the award to everyone who played');
SELECT set_config('request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000007792","role":"authenticated"}', true);
SELECT is(pg_temp.holders(now()), '{}'::int[], 'a non-member cannot read it');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);

DELETE FROM public.matches WHERE id = '60000000-0000-0000-0000-000000007792';
SELECT is(pg_temp.holders(now()), '{}'::int[], 'a deleted match that leaves the season below its goal withdraws it');
SELECT pg_temp.play(3, now(), 1, 2, 3, 6);
SELECT is(pg_temp.holders(now()), ARRAY[1, 2, 3, 4, 6], 'the match that reaches the goal grants it');

-- ------------------------------------------------------------
-- A closed season
-- ------------------------------------------------------------
SELECT pg_temp.play(4, '2026-02-10 18:00Z', 1, 2, 3, 4);
SELECT private.sync_group_seasons('20000000-0000-0000-0000-000000007791');
SELECT pg_temp.store_goal('2026-02-10', 2);
SELECT private.close_group_seasons('20000000-0000-0000-0000-000000007791');
SELECT is(pg_temp.holders('2026-02-10'), '{}'::int[], 'a season one match short grants nothing');

SELECT pg_temp.play(5, '2026-02-11 18:00Z', 1, 2, 3, 5);
SELECT is(pg_temp.holders('2026-02-10'), ARRAY[1, 2, 3, 4, 5], 'a match recorded late can meet a closed season''s challenge');
SELECT is(
  (SELECT array_agg((SELECT count(*)::int FROM jsonb_array_elements(awards) AS a WHERE a ->> 'award' = 'challenge_met') ORDER BY version)
   FROM public.group_season_snapshots
   WHERE group_id = '20000000-0000-0000-0000-000000007791' AND year = 2026 AND quarter = 1),
  ARRAY[0, 5],
  'as a correction, in a new version of its snapshot'
);

-- ------------------------------------------------------------
-- Deleted players, as in the other awards
-- ------------------------------------------------------------
UPDATE public.players SET deleted_at = now() WHERE id = pg_temp.p(1);
SELECT public.refresh_group_projections('20000000-0000-0000-0000-000000007791');
SELECT is(
  ARRAY[pg_temp.holders(now())::text, pg_temp.holders('2026-02-10')::text],
  ARRAY['{2,3,4,6}', '{1,2,3,4,5}'],
  'a deleted player loses the current season''s award, which stays met, and keeps earlier ones'
);
SELECT ok(
  (public.reconcile_group_projections('20000000-0000-0000-0000-000000007791') ->> 'inSync')::boolean,
  'the stored awards equal a fresh computation'
);

SELECT * FROM finish();
ROLLBACK;
