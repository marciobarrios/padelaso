-- MAR-662: a vote and a team correction at the same instant. Whichever goes
-- first, no vote for a replaced player is left in the match.
--
-- Each side runs in its own connection and commits, so the fixtures are
-- committed and removed at the end.
BEGIN;

CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;

SELECT plan(8);

-- lock_timeout makes a connection that waits on a lock fail instead of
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
CREATE FUNCTION pg_temp.drop_fixtures()
RETURNS text
LANGUAGE sql
AS $function$
  SELECT $sql$
    DELETE FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000000662';
    DELETE FROM public.players WHERE group_id = '20000000-0000-0000-0000-000000000662';
    DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-000000000662';
    DELETE FROM auth.users WHERE id IN ('10000000-0000-0000-0000-000000006621', '10000000-0000-0000-0000-000000006625');
  $sql$;
$function$;

-- Ana and Lucia played Pablo and Marta. Jose, who didn't play, makes the
-- corrections.
CREATE FUNCTION pg_temp.reset_fixtures()
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM extensions.dblink_exec('setup', pg_temp.drop_fixtures());
  PERFORM extensions.dblink_exec('setup', $sql$
    INSERT INTO auth.users (id, email)
    VALUES
      ('10000000-0000-0000-0000-000000006621', 'vote-race-ana@example.com'),
      ('10000000-0000-0000-0000-000000006625', 'vote-race-jose@example.com');
    INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
    VALUES ('20000000-0000-0000-0000-000000000662', 'Vote race', 'V', 'VOT662', '10000000-0000-0000-0000-000000006621');
    INSERT INTO public.group_members (group_id, user_id, role)
    VALUES
      ('20000000-0000-0000-0000-000000000662', '10000000-0000-0000-0000-000000006621', 'member'),
      ('20000000-0000-0000-0000-000000000662', '10000000-0000-0000-0000-000000006625', 'member');
    INSERT INTO public.players (id, name, emoji, group_id, user_id)
    VALUES
      ('50000000-0000-0000-0000-000000006621', 'Ana', 'A', '20000000-0000-0000-0000-000000000662', '10000000-0000-0000-0000-000000006621'),
      ('50000000-0000-0000-0000-000000006622', 'Pablo', 'P', '20000000-0000-0000-0000-000000000662', null),
      ('50000000-0000-0000-0000-000000006623', 'Lucia', 'L', '20000000-0000-0000-0000-000000000662', null),
      ('50000000-0000-0000-0000-000000006624', 'Marta', 'M', '20000000-0000-0000-0000-000000000662', null),
      ('50000000-0000-0000-0000-000000006625', 'Jose', 'J', '20000000-0000-0000-0000-000000000662', '10000000-0000-0000-0000-000000006625');
    INSERT INTO public.matches (id, group_id, created_by, team1, team2, sets)
    VALUES (
      '60000000-0000-0000-0000-000000000662', '20000000-0000-0000-0000-000000000662', '10000000-0000-0000-0000-000000006621',
      ARRAY['50000000-0000-0000-0000-000000006621', '50000000-0000-0000-0000-000000006623']::uuid[],
      ARRAY['50000000-0000-0000-0000-000000006622', '50000000-0000-0000-0000-000000006624']::uuid[],
      '[{"team1Score": 6, "team2Score": 3}]'
    );
  $sql$);
END;
$function$;

CREATE FUNCTION pg_temp.query(p_action text)
RETURNS text
LANGUAGE sql
AS $function$
  SELECT CASE p_action
    -- The write the apps make (castMatchVote): Ana votes for Marta.
    WHEN 'vote' THEN $sql$
      INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type)
      VALUES ('60000000-0000-0000-0000-000000000662', '50000000-0000-0000-0000-000000006621',
              '50000000-0000-0000-0000-000000006624', 'mvp')
      ON CONFLICT (match_id, voter_player_id, vote_type)
      DO UPDATE SET match_id = excluded.match_id, voter_player_id = excluded.voter_player_id,
                    voted_for_player_id = excluded.voted_for_player_id, vote_type = excluded.vote_type
      RETURNING 'saved'
    $sql$
    -- Jose played instead of Marta: a direct update (the web), then
    -- update_match (the phone and the assistant).
    WHEN 'correct teams' THEN $sql$
      UPDATE public.matches
      SET team2 = ARRAY['50000000-0000-0000-0000-000000006622', '50000000-0000-0000-0000-000000006625']::uuid[]
      WHERE id = '60000000-0000-0000-0000-000000000662'
      RETURNING 'saved'
    $sql$
    WHEN 'update_match' THEN $sql$
      SELECT replace(public.update_match(jsonb_build_object(
        'groupId', '20000000-0000-0000-0000-000000000662',
        'matchId', '60000000-0000-0000-0000-000000000662',
        'expectedVersion', (
          public.get_match_detail('20000000-0000-0000-0000-000000000662', '60000000-0000-0000-0000-000000000662')
          ->> 'version')::bigint,
        'idempotencyKey', 'vote-race',
        'patch', jsonb_build_object(
          'team1', jsonb_build_array('50000000-0000-0000-0000-000000006621', '50000000-0000-0000-0000-000000006623'),
          'team2', jsonb_build_array('50000000-0000-0000-0000-000000006622', '50000000-0000-0000-0000-000000006625'))
      )) ->> 'status', 'updated', 'saved')
    $sql$
    WHEN 'save score' THEN $sql$
      UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 4}]'
      WHERE id = '60000000-0000-0000-0000-000000000662'
      RETURNING 'saved'
    $sql$
  END;
$function$;

-- Runs p_first inside an open transaction and starts p_second; p_first commits
-- once p_second waits on it or has finished. Returns p_second's error, or null.
-- The vote runs as Ana, everything else as Jose.
CREATE FUNCTION pg_temp.race(p_first text, p_second text)
RETURNS text
LANGUAGE plpgsql
AS $function$
DECLARE
  v_first text := CASE p_first WHEN 'vote' THEN 'ana' ELSE 'jose' END;
  v_second text := CASE p_second WHEN 'vote' THEN 'ana' ELSE 'jose' END;
  v_first_pid integer;
  v_second_pid integer;
  v_result text;
  v_error text;
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
BEGIN
  SELECT pid INTO v_first_pid FROM extensions.dblink(v_first, 'SELECT pg_backend_pid()') AS r(pid integer);
  SELECT pid INTO v_second_pid FROM extensions.dblink(v_second, 'SELECT pg_backend_pid()') AS r(pid integer);

  PERFORM extensions.dblink_exec(v_first, 'BEGIN');
  SELECT r.result INTO v_result FROM extensions.dblink(v_first, pg_temp.query(p_first)) AS r(result text);
  -- update_match returns its errors instead of raising them.
  IF v_result IS DISTINCT FROM 'saved' THEN
    RAISE EXCEPTION 'the first side was not saved: %', p_first;
  END IF;

  PERFORM extensions.dblink_send_query(v_second, pg_temp.query(p_second));
  WHILE extensions.dblink_is_busy(v_second) = 1
    AND NOT v_first_pid = ANY(pg_blocking_pids(v_second_pid))
  LOOP
    IF clock_timestamp() > v_deadline THEN
      RAISE EXCEPTION 'the second side neither waited nor finished';
    END IF;
  END LOOP;
  PERFORM extensions.dblink_exec(v_first, 'COMMIT');

  PERFORM * FROM extensions.dblink_get_result(v_second, false) AS r(result text);
  v_error := NULLIF(extensions.dblink_error_message(v_second), 'OK');
  PERFORM * FROM extensions.dblink_get_result(v_second, false) AS r(result text);
  RETURN v_error;
END;
$function$;

CREATE FUNCTION pg_temp.votes()
RETURNS text[]
LANGUAGE sql
AS $function$
  SELECT votes FROM extensions.dblink('setup', $sql$
    SELECT coalesce(array_agg(voter.name || ' > ' || voted_for.name ORDER BY voter.name), '{}')
    FROM public.match_votes AS vote
    JOIN public.players AS voter ON voter.id = vote.voter_player_id
    JOIN public.players AS voted_for ON voted_for.id = vote.voted_for_player_id
    WHERE vote.match_id = '60000000-0000-0000-0000-000000000662'
  $sql$) AS r(votes text[]);
$function$;

DO $setup$
BEGIN
  PERFORM extensions.dblink_connect(name, pg_temp.local_db_connection_string())
  FROM unnest(ARRAY['setup', 'ana', 'jose']) AS name;
  PERFORM extensions.dblink_exec('ana', $sql$
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000006621';
  $sql$);
  PERFORM extensions.dblink_exec('jose', $sql$
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000006625';
  $sql$);
END;
$setup$;

-- The correction goes first: the vote waits, then sees the new teams.
SELECT pg_temp.reset_fixtures();
SELECT alike(
  pg_temp.race('correct teams', 'vote'),
  '%The player is not part of this match%',
  'a vote for a player being replaced is refused'
);
SELECT is(pg_temp.votes(), '{}'::text[], 'no vote for the replaced player was saved');

-- The same when the vote already exists and is being changed.
SELECT pg_temp.reset_fixtures();
SELECT extensions.dblink_exec('setup', $sql$
  INSERT INTO public.match_votes (match_id, voter_player_id, voted_for_player_id, vote_type)
  VALUES ('60000000-0000-0000-0000-000000000662', '50000000-0000-0000-0000-000000006621',
          '50000000-0000-0000-0000-000000006622', 'mvp')
$sql$);
SELECT alike(
  pg_temp.race('update_match', 'vote'),
  '%The player is not part of this match%',
  'a vote cannot change to a player update_match is replacing'
);
SELECT is(pg_temp.votes(), ARRAY['Ana > Pablo'], 'the earlier vote, for a player who stays, is kept');

-- The vote goes first: the correction waits, then removes it.
SELECT pg_temp.reset_fixtures();
SELECT is(pg_temp.race('vote', 'correct teams'), NULL, 'the correction waits for the vote and succeeds');
SELECT is(pg_temp.votes(), '{}'::text[], 'the correction removes the vote saved just before it');

-- A score being saved delays a valid vote, and doesn't refuse it.
SELECT pg_temp.reset_fixtures();
SELECT is(pg_temp.race('save score', 'vote'), NULL, 'a vote cast while the score is being saved is accepted');
SELECT is(pg_temp.votes(), ARRAY['Ana > Marta'], 'and it is saved');

DO $cleanup$
BEGIN
  PERFORM extensions.dblink_disconnect('ana');
  PERFORM extensions.dblink_disconnect('jose');
  PERFORM extensions.dblink_exec('setup', pg_temp.drop_fixtures());
  PERFORM extensions.dblink_disconnect('setup');
END;
$cleanup$;

SELECT * FROM finish();
ROLLBACK;
