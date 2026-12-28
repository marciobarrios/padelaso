BEGIN;

SELECT plan(1);

-- MAR-823: job history older than a week is deleted, and the rest stays to
-- debug a failed job.

DELETE FROM cron.job_run_details;
-- Numbered below the real runs, which go on during the test.
INSERT INTO cron.job_run_details (jobid, runid, username, status, start_time)
VALUES
  (1, -6, current_user, 'succeeded', now() - interval '9 days'),
  (1, -5, current_user, 'failed', NULL),
  (1, -4, current_user, 'failed', now() - interval '7 days 1 minute'),
  (1, -3, current_user, 'failed', now() - interval '6 days 23 hours'),
  (1, -2, current_user, 'failed', NULL),
  (1, -1, current_user, 'running', now());

-- What the scheduled job runs.
DO $$ BEGIN EXECUTE (SELECT command FROM cron.job WHERE jobname = 'delete-old-job-history'); END $$;

SELECT results_eq(
  'SELECT runid FROM cron.job_run_details WHERE runid < 0 ORDER BY runid',
  ARRAY[-3, -2, -1]::bigint[],
  'only runs older than a week are deleted, with or without dates'
);

SELECT * FROM finish();
ROLLBACK;
