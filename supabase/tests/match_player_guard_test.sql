-- MAR-425: a direct write from a client can't put a deleted player or another
-- group's player into a match or an event.
BEGIN;

CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;

SELECT plan(20);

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

SELECT ok(
  NOT has_function_privilege('anon', 'private.lock_match_players(uuid, uuid[])', 'execute'),
  'anon cannot lock players'
);

-- ------------------------------------------------------------
-- MAR-442: a match written while one of its players is being deleted.
-- Each side runs in its own connection and commits, so these fixtures are
-- committed and removed at the end. Nothing above holds a lock they need.
-- ------------------------------------------------------------
-- lock_timeout makes a race connection that waits on a lock fail instead of
-- hanging: Postgres can't detect a deadlock that goes through dblink.
CREATE FUNCTION pg_temp.local_db_connection_string()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT format(
    'hostaddr=%s port=%s dbname=%L user=postgres password=postgres options=''-csearch_path= -clock_timeout=10s''',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  );
$function$;

-- Dropped before writing them too, so a run interrupted before its cleanup
-- doesn't break the next one.
CREATE FUNCTION pg_temp.drop_race_fixtures()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT $sql$
    DELETE FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000000442';
    DELETE FROM public.players WHERE group_id = '20000000-0000-0000-0000-000000000442';
    DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-000000000442';
    DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000000442';
  $sql$;
$function$;

-- Four active players, all created by the member, who may delete any of them.
CREATE FUNCTION pg_temp.reset_race_fixtures()
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM extensions.dblink_exec('race_setup', pg_temp.drop_race_fixtures());
  PERFORM extensions.dblink_exec(
    'race_setup',
    $sql$
      INSERT INTO auth.users (id, email)
      VALUES ('10000000-0000-0000-0000-000000000442', 'guard-race@example.com');
      INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
      VALUES ('20000000-0000-0000-0000-000000000442', 'Race group', 'R', 'RACE42', '10000000-0000-0000-0000-000000000442');
      INSERT INTO public.group_members (group_id, user_id, role)
      VALUES ('20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000442', 'admin');
      INSERT INTO public.players (id, name, emoji, group_id, created_by)
      VALUES
        ('50000000-0000-0000-0000-000000000441', 'A', 'A', '20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000442'),
        ('50000000-0000-0000-0000-000000000442', 'B', 'B', '20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000442'),
        ('50000000-0000-0000-0000-000000000443', 'C', 'C', '20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000442'),
        ('50000000-0000-0000-0000-000000000444', 'D', 'D', '20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000442');
    $sql$
  );
END;
$function$;

-- Each side's query. The side that goes first holds its transaction open for
-- a second after its write.
CREATE FUNCTION pg_temp.race_query(p_side text, p_hold boolean)
RETURNS text
LANGUAGE sql
AS $function$
  SELECT format(
    $query$
      WITH written AS MATERIALIZED (%s)
      SELECT written.result FROM written CROSS JOIN LATERAL (SELECT pg_sleep(%s)) AS held
    $query$,
    CASE p_side
      WHEN 'race_insert' THEN $write$
        INSERT INTO public.matches (group_id, created_by, team1, team2, sets)
        VALUES ('20000000-0000-0000-0000-000000000442', '10000000-0000-0000-0000-000000000442',
                ARRAY['50000000-0000-0000-0000-000000000441', '50000000-0000-0000-0000-000000000442']::uuid[],
                ARRAY['50000000-0000-0000-0000-000000000443', '50000000-0000-0000-0000-000000000444']::uuid[],
                '[{"team1Score": 6, "team2Score": 3}]')
        RETURNING id::text AS result
      $write$
      ELSE $write$
        SELECT public.delete_player_atomic('50000000-0000-0000-0000-000000000444')::text AS result
      $write$
    END,
    CASE WHEN p_hold THEN 1 ELSE 0 END
  );
$function$;

CREATE TEMP TABLE race_results (side text, result text, error text);

-- Starts the first side, then the second 0.2 s later, and records each
-- side's result or error.
CREATE FUNCTION pg_temp.race(p_first text, p_second text)
RETURNS void
LANGUAGE plpgsql
AS $function$
DECLARE
  v_side text;
  v_result text;
BEGIN
  DELETE FROM race_results;
  PERFORM extensions.dblink_send_query(p_first, pg_temp.race_query(p_first, true));
  PERFORM pg_sleep(0.2);
  PERFORM extensions.dblink_send_query(p_second, pg_temp.race_query(p_second, false));
  FOREACH v_side IN ARRAY ARRAY[p_first, p_second] LOOP
    v_result := NULL;
    SELECT r.result INTO v_result FROM extensions.dblink_get_result(v_side, false) AS r(result text);
    INSERT INTO race_results
    VALUES (v_side, v_result, NULLIF(extensions.dblink_error_message(v_side), 'OK'));
    PERFORM * FROM extensions.dblink_get_result(v_side, false) AS r(result text);
  END LOOP;
END;
$function$;

DO $setup$
BEGIN
  PERFORM extensions.dblink_connect('race_setup', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_connect('race_insert', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_connect('race_delete', pg_temp.local_db_connection_string());
  PERFORM extensions.dblink_exec(
    connection,
    $sql$
      SET ROLE authenticated;
      SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000000442';
    $sql$
  )
  FROM unnest(ARRAY['race_insert', 'race_delete']) AS connection;
END;
$setup$;

-- The deletion goes first: the match waits for it, then sees the player gone.
SELECT pg_temp.reset_race_fixtures();
SELECT pg_temp.race('race_delete', 'race_insert');

SELECT alike(
  (SELECT error FROM race_results WHERE side = 'race_insert'),
  '%Some players are not in this group%',
  'a match written during a player''s deletion is refused'
);
SELECT is(
  (SELECT count FROM extensions.dblink(
    'race_setup',
    $sql$ SELECT count(*) FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000000442' $sql$
  ) AS r(count bigint)),
  0::bigint,
  'no match with the deleted player was committed'
);

-- The match goes first: the deletion waits for it and keeps it.
SELECT pg_temp.reset_race_fixtures();
SELECT pg_temp.race('race_insert', 'race_delete');

SELECT is(
  (SELECT error FROM race_results WHERE side = 'race_insert'),
  NULL,
  'a match written just before the deletion is saved'
);
SELECT is(
  (SELECT result::jsonb ->> 'kept_matches' FROM race_results WHERE side = 'race_delete'),
  '1',
  'the deletion waits for that match and keeps it'
);

DO $cleanup$
BEGIN
  PERFORM extensions.dblink_disconnect('race_insert');
  PERFORM extensions.dblink_disconnect('race_delete');
  PERFORM extensions.dblink_exec('race_setup', pg_temp.drop_race_fixtures());
  PERFORM extensions.dblink_disconnect('race_setup');
END;
$cleanup$;

SELECT * FROM finish();
ROLLBACK;
