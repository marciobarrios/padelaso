-- MAR-824: tell the owner when a scheduled job keeps failing or notifications
-- can't be sent. Until now the only trace was in the database.
--
-- Every fifteen minutes the database checks in with one Sentry cron monitor and
-- says whether anything is wrong. It talks to Sentry directly, because the web
-- app may be what's down. Sentry also alerts when the check-ins stop, which
-- covers what the database can't report: itself, pg_cron or pg_net not working.
--
-- Sentry only learns that something is wrong. To see what:
--   select * from private.health_problems();
--
-- Nothing is sent until the environment has its monitor's address, once. The
-- first check-in creates the monitor:
--   insert into private.health_monitor (url) values
--     ('https://<ingest host>/api/<project id>/cron/database-jobs/<public key>/');
--
-- New objects only: nothing existing changes.
--
-- Rollback: select cron.unschedule('check-health'); drop the two functions and
-- the table; then delete the monitor in Sentry, or it reports missed check-ins.

create table private.health_monitor (
  only_row boolean primary key default true check (only_row),
  url text not null
);

comment on table private.health_monitor is
  'The Sentry cron monitor this environment checks in with (MAR-824). No row: nobody is told.';

alter table private.health_monitor enable row level security;
revoke all on table private.health_monitor from public, anon, authenticated, service_role;

create function private.health_problems()
returns table (problem text, details text)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Three in a row, so a passing failure (a deadlock, a restart) tells nobody.
  select 'Scheduled job keeps failing: ' || j.jobname, pg_catalog.max(run.return_message)
  from cron.job as j
  cross join lateral (
    -- By runid, the only index there is.
    select r.status, r.return_message
    from cron.job_run_details as r
    where r.jobid = j.jobid and r.status in ('succeeded', 'failed')
    order by r.runid desc
    limit 3
  ) as run
  where j.active
  group by j.jobid, j.jobname
  having pg_catalog.count(*) = 3 and pg_catalog.bool_and(run.status = 'failed')

  union all

  -- The web app is called every minute while one is due, and claiming or
  -- retrying one takes it out of here within a minute or two. So it can't be
  -- reached, turns the call down, or stopped halfway through sending.
  select 'Notifications are not being sent',
    pg_catalog.count(*) || ' overdue, the oldest since ' || pg_catalog.min(d.next_at)
  from private.notification_deliveries as d
  where d.next_at < pg_catalog.now() - interval '15 minutes'
  having pg_catalog.count(*) > 0;
$$;

revoke all on function private.health_problems() from public, anon, authenticated;

create function private.check_health()
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  -- The settings go with every check-in, so the monitor needs no setup. Two in
  -- a row before alerting, so one lost on the way tells nobody.
  select net.http_post(
    url := m.url,
    body := pg_catalog.jsonb_build_object(
      'status', case when exists (select 1 from private.health_problems()) then 'error' else 'ok' end,
      'monitor_config', pg_catalog.jsonb_build_object(
        'schedule', pg_catalog.jsonb_build_object('type', 'crontab', 'value', '*/15 * * * *'),
        'checkin_margin', 5,
        'failure_issue_threshold', 2,
        'recovery_threshold', 1
      )
    )
  )
  from private.health_monitor as m;
$$;

revoke all on function private.check_health() from public, anon, authenticated;

select cron.schedule('check-health', '*/15 * * * *', 'select private.check_health()');
