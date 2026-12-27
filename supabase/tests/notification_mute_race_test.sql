-- MAR-817: a kind turned off at the same instant as one of its notifications
-- is queued leaves nothing waiting, whichever goes first.
--
-- Each side runs in its own connection and commits, so the fixtures are
-- committed and removed at the end.
BEGIN;

CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;

SELECT plan(4);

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
    DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-000000008171';
    DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000008171';
  $sql$;
$function$;

CREATE FUNCTION pg_temp.queue(p_kind text)
RETURNS text
LANGUAGE sql
AS $function$
  SELECT format($sql$
    SELECT 'done' FROM private.queue_notification('20000000-0000-0000-0000-000000008171',
      '10000000-0000-0000-0000-000000008171', %L, '20000000-0000-0000-0000-000000008171', now())
  $sql$, p_kind);
$function$;

CREATE FUNCTION pg_temp.mute(p_kind text)
RETURNS text
LANGUAGE sql
AS $function$
  SELECT format($sql$
    INSERT INTO public.notification_mutes (group_id, kind)
    VALUES ('20000000-0000-0000-0000-000000008171', %L) RETURNING 'done'
  $sql$, p_kind);
$function$;

-- Runs p_first in a transaction and p_second against it, then commits p_first.
-- True when p_second had to wait for it.
CREATE FUNCTION pg_temp.overlap(p_first_conn text, p_first text, p_second_conn text, p_second text)
RETURNS boolean
LANGUAGE plpgsql
AS $function$
DECLARE
  v_second_pid int;
  v_waited boolean := false;
BEGIN
  SELECT pid INTO v_second_pid FROM extensions.dblink(p_second_conn, 'SELECT pg_catalog.pg_backend_pid()') AS t(pid int);
  PERFORM extensions.dblink_exec(p_first_conn, 'BEGIN');
  PERFORM * FROM extensions.dblink(p_first_conn, p_first) AS t(result text);
  PERFORM extensions.dblink_send_query(p_second_conn, p_second);
  -- Until it finishes or is seen waiting for a lock.
  WHILE extensions.dblink_is_busy(p_second_conn) = 1 AND NOT v_waited LOOP
    v_waited := pg_catalog.cardinality(pg_catalog.pg_blocking_pids(v_second_pid)) > 0;
  END LOOP;
  PERFORM extensions.dblink_exec(p_first_conn, 'COMMIT');
  PERFORM * FROM extensions.dblink_get_result(p_second_conn) AS t(result text);
  PERFORM * FROM extensions.dblink_get_result(p_second_conn) AS t(result text);
  RETURN v_waited;
END;
$function$;

DO $setup$
BEGIN
  PERFORM extensions.dblink_connect(name, pg_temp.local_db_connection_string())
  FROM unnest(ARRAY['setup', 'sender', 'person']) AS name;
  PERFORM extensions.dblink_exec('setup', pg_temp.drop_fixtures());
  PERFORM extensions.dblink_exec('setup', $sql$
    INSERT INTO auth.users (id, email) VALUES ('10000000-0000-0000-0000-000000008171', 'mute-race@example.com');
    INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
    VALUES ('20000000-0000-0000-0000-000000008171', 'Mute race', 'M', 'MUT817', '10000000-0000-0000-0000-000000008171');
    INSERT INTO public.group_members (group_id, user_id)
    VALUES ('20000000-0000-0000-0000-000000008171', '10000000-0000-0000-0000-000000008171');
  $sql$);
  PERFORM extensions.dblink_exec('person', $sql$
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '10000000-0000-0000-0000-000000008171';
  $sql$);
END;
$setup$;

SELECT ok(
  pg_temp.overlap('sender', pg_temp.queue('match_recorded'), 'person', pg_temp.mute('match_recorded')),
  'turning a kind off waits for a notification being queued'
);
SELECT is_empty('SELECT * FROM private.notification_queue WHERE kind = ''match_recorded'' AND group_id = ''20000000-0000-0000-0000-000000008171''', 'and drops it');
SELECT ok(
  pg_temp.overlap('person', pg_temp.mute('voting_open'), 'sender', pg_temp.queue('voting_open')),
  'queuing waits for a kind being turned off'
);
SELECT is_empty('SELECT * FROM private.notification_queue WHERE kind = ''voting_open'' AND group_id = ''20000000-0000-0000-0000-000000008171''', 'and queues nothing');

DO $cleanup$
BEGIN
  PERFORM extensions.dblink_exec('setup', pg_temp.drop_fixtures());
  PERFORM extensions.dblink_disconnect(name) FROM unnest(ARRAY['setup', 'sender', 'person']) AS name;
END;
$cleanup$;

SELECT * FROM finish();
ROLLBACK;
