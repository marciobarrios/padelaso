BEGIN;

SELECT plan(8);

-- MAR-824: Sentry hears about it when a scheduled job keeps failing or
-- notifications can't be sent, and not about a passing failure.

-- Only what each case sets up counts.
DELETE FROM cron.job_run_details;
DELETE FROM private.notification_deliveries;
DELETE FROM private.health_monitor;
INSERT INTO private.health_monitor (url) VALUES ('http://127.0.0.1:9/monitor');

SELECT cron.schedule('mar-824', '0 0 1 1 *', 'select 1');

-- The job's next run ended like this. Numbered far above the real runs.
CREATE FUNCTION pg_temp.ran(p_status text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO cron.job_run_details (jobid, runid, username, status, return_message)
  SELECT jobid, (SELECT greatest(max(runid), 1000000000) + 1 FROM cron.job_run_details), current_user, p_status, 'the error' FROM cron.job WHERE jobname = 'mar-824';
$$;
-- What Sentry is told now.
CREATE FUNCTION pg_temp.told() RETURNS text
LANGUAGE sql AS $$
  DELETE FROM net.http_request_queue WHERE url = 'http://127.0.0.1:9/monitor';
  SELECT private.check_health();
  SELECT convert_from(body, 'utf8')::jsonb ->> 'status' FROM net.http_request_queue WHERE url = 'http://127.0.0.1:9/monitor';
$$;

SELECT pg_temp.ran('succeeded');
SELECT pg_temp.ran('failed');
SELECT pg_temp.ran('failed');
SELECT is(pg_temp.told(), 'ok', 'a job that failed twice may still recover');
SELECT pg_temp.ran('failed');
SELECT is(pg_temp.told(), 'error', 'three times in a row is a problem');
SELECT results_eq(
  'SELECT * FROM private.health_problems()',
  $$VALUES ('Scheduled job keeps failing: mar-824', 'the error')$$,
  'and the database says which job and why'
);
SELECT pg_temp.ran('succeeded');
SELECT is(pg_temp.told(), 'ok', 'until it works again');

INSERT INTO auth.users (id, email) VALUES ('10000000-0000-0000-0000-000000824001', 'health@example.com');
INSERT INTO auth.sessions (id, user_id)
VALUES ('30000000-0000-0000-0000-000000824001', '10000000-0000-0000-0000-000000824001');
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000824', 'Health', 'H', 'HEA824', '10000000-0000-0000-0000-000000824001');
INSERT INTO public.group_members (group_id, user_id)
VALUES ('20000000-0000-0000-0000-000000000824', '10000000-0000-0000-0000-000000824001');
INSERT INTO public.notification_devices (token, user_id, session_id, platform, locale)
VALUES ('phone-824', '10000000-0000-0000-0000-000000824001', '30000000-0000-0000-0000-000000824001', 'ios', 'es');
INSERT INTO private.notification_deliveries (group_id, user_id, kind, subject_id, details, token, next_at)
VALUES ('20000000-0000-0000-0000-000000000824', '10000000-0000-0000-0000-000000824001', 'friend_joined',
  '20000000-0000-0000-0000-000000000824', '{}', 'phone-824', now() - interval '14 minutes');
SELECT is(pg_temp.told(), 'ok', 'a notification can be a little late');
UPDATE private.notification_deliveries SET next_at = now() - interval '16 minutes';
SELECT is(pg_temp.told(), 'error', 'one still waiting after 15 minutes is a problem');

DELETE FROM private.health_monitor;
SELECT is(pg_temp.told(), NULL, 'an environment without a monitor tells nobody');

SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT * FROM private.health_problems()', '42501', NULL, 'the apps cannot read the problems');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
