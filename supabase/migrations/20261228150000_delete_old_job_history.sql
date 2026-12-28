-- MAR-823: pg_cron keeps a row for every run of a scheduled job and never
-- deletes any. With several jobs running every minute, that's millions of rows
-- a year. Once a day, delete the runs older than a week.
--
-- private.health_problems() reads each job's last three runs from here, so a
-- job that runs less than every other day would never count as failing.
--
-- Rollback: select cron.unschedule('delete-old-job-history');

select cron.schedule(
  'delete-old-job-history',
  '23 3 * * *',
  -- By runid, because a run that couldn't start has no dates.
  $$delete from cron.job_run_details
    where runid <= (
      select max(runid) from cron.job_run_details where start_time < now() - interval '7 days'
    )$$
);
