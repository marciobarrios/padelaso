-- MAR-795: two people take a match's last spot at the same instant. Both
-- sign-ups are saved: the first is in, the other is first on the waiting list.
--
-- Each side runs in its own connection and commits, so the fixtures are
-- committed and removed at the end.
BEGIN;

CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;

SELECT plan(3);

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
    DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-000000007951';
    DELETE FROM auth.users WHERE id IN ('10000000-0000-0000-0000-000000007951', '10000000-0000-0000-0000-000000007952');
  $sql$;
$function$;

CREATE FUNCTION pg_temp.sign_up(p_player text)
RETURNS text
LANGUAGE sql
AS $function$
  SELECT format($sql$
    INSERT INTO public.scheduled_match_signups (scheduled_match_id, player_id)
    VALUES ('70000000-0000-0000-0000-000000007951', %L) RETURNING 'saved'
  $sql$, p_player);
$function$;

DO $setup$
BEGIN
  PERFORM extensions.dblink_connect(name, pg_temp.local_db_connection_string())
  FROM unnest(ARRAY['setup', 'ana', 'jose']) AS name;
  PERFORM extensions.dblink_exec('setup', pg_temp.drop_fixtures());
  PERFORM extensions.dblink_exec('setup', $sql$
    INSERT INTO auth.users (id, email)
    VALUES
      ('10000000-0000-0000-0000-000000007951', 'signup-race-ana@example.com'),
      ('10000000-0000-0000-0000-000000007952', 'signup-race-jose@example.com');
    INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
    VALUES ('20000000-0000-0000-0000-000000007951', 'Sign-up race', 'S', 'SGN795', '10000000-0000-0000-0000-000000007951');
    INSERT INTO public.group_members (group_id, user_id, role)
    VALUES
      ('20000000-0000-0000-0000-000000007951', '10000000-0000-0000-0000-000000007951', 'member'),
      ('20000000-0000-0000-0000-000000007951', '10000000-0000-0000-0000-000000007952', 'member');
    INSERT INTO public.players (id, name, emoji, group_id, user_id)
    VALUES
      ('50000000-0000-0000-0000-000000007951', 'Ana', 'A', '20000000-0000-0000-0000-000000007951', '10000000-0000-0000-0000-000000007951'),
      ('50000000-0000-0000-0000-000000007952', 'Jose', 'J', '20000000-0000-0000-0000-000000007951', '10000000-0000-0000-0000-000000007952');
    INSERT INTO public.scheduled_matches (id, group_id, starts_at, spots)
    VALUES ('70000000-0000-0000-0000-000000007951', '20000000-0000-0000-0000-000000007951', now() + interval '1 day', 1);
  $sql$);
  PERFORM extensions.dblink_exec('ana', $sql$
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000007951';
  $sql$);
  PERFORM extensions.dblink_exec('jose', $sql$
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000007952';
  $sql$);
END;
$setup$;

-- Ana signs up in an open transaction and Jose starts; Ana commits once Jose
-- waits on her or has finished. Returns whether Jose waited, and his error.
CREATE FUNCTION pg_temp.race(OUT waited boolean, OUT error text)
LANGUAGE plpgsql
AS $function$
DECLARE
  v_ana integer;
  v_jose integer;
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
BEGIN
  SELECT pid INTO v_ana FROM extensions.dblink('ana', 'SELECT pg_backend_pid()') AS r(pid integer);
  SELECT pid INTO v_jose FROM extensions.dblink('jose', 'SELECT pg_backend_pid()') AS r(pid integer);

  PERFORM extensions.dblink_exec('ana', 'BEGIN');
  PERFORM * FROM extensions.dblink('ana', pg_temp.sign_up('50000000-0000-0000-0000-000000007951')) AS r(result text);
  PERFORM extensions.dblink_send_query('jose', pg_temp.sign_up('50000000-0000-0000-0000-000000007952'));
  LOOP
    waited := v_ana = ANY(pg_blocking_pids(v_jose));
    EXIT WHEN waited OR extensions.dblink_is_busy('jose') = 0;
    IF clock_timestamp() > v_deadline THEN
      RAISE EXCEPTION 'the second sign-up neither waited nor finished';
    END IF;
  END LOOP;
  PERFORM extensions.dblink_exec('ana', 'COMMIT');

  PERFORM * FROM extensions.dblink_get_result('jose', false) AS r(result text);
  error := NULLIF(extensions.dblink_error_message('jose'), 'OK');
  PERFORM * FROM extensions.dblink_get_result('jose', false) AS r(result text);
END;
$function$;

CREATE TEMP TABLE outcome AS SELECT * FROM pg_temp.race();

SELECT ok((SELECT waited FROM outcome), 'the second sign-up waits for the first to finish');
SELECT is((SELECT error FROM outcome), NULL, 'and is saved too');
SELECT results_eq(
  $$SELECT * FROM extensions.dblink('setup', $sql$
      SELECT p.name, s.waiting FROM public.scheduled_match_places AS s
      JOIN public.players AS p ON p.id = s.player_id
      WHERE s.scheduled_match_id = '70000000-0000-0000-0000-000000007951' ORDER BY s.place
    $sql$) AS r(name text, waiting boolean)$$,
  $$VALUES ('Ana', false), ('Jose', true)$$,
  'only one of them gets the last spot; the other waits'
);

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
