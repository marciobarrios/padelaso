-- MAR-264: a corrected quarter keeps its season.
--
-- A match recorded late into an ended quarter, earlier than every season the
-- group has, writes a correction for that quarter. If the match is deleted or
-- moved before the seasons are read, the next sync started the history at the
-- earliest remaining match, so that quarter never got a season and
-- get_group_seasons had nowhere to put its correctedAt.
--
-- The sync now also starts no later than the earliest corrected quarter.
-- Seasons are never deleted, so once created the quarter stays.

-- As in 20261209090000_share_season_entries_and_quarter_end.sql, with the
-- earliest corrected quarter in the start. Same signature and grants.
create or replace function private.sync_group_seasons(p_group_id uuid, p_now timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text;
  v_rule smallint;
  v_row_rule smallint;
  v_grace smallint;
  v_current date;
  v_first date;
  v_quarter date;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_closes_at timestamptz;
  v_status text;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('group_seasons:' || p_group_id::text, 0)
  );

  select g.timezone into v_timezone from public.groups as g where g.id = p_group_id;
  if not found then
    return;
  end if;

  -- New seasons take the latest rules; existing ones keep the version they
  -- were created under (its grace days set their deadline).
  select max(r.version) into v_rule from public.season_rule_versions as r;

  v_current := private.season_quarter_start(p_now, v_timezone);

  select least(
    v_current,
    (
      select min(private.season_quarter_start(m.date, v_timezone))
      from public.matches as m
      where m.group_id = p_group_id
        -- Matches inside known seasons cannot move the start earlier; a day
        -- of margin covers a timezone change shifting the boundary.
        and m.date < coalesce(
          (select min(s.starts_at) from public.group_seasons as s where s.group_id = p_group_id) + interval '1 day',
          'infinity'
        )
        and private.match_is_season_eligible(m.finished_at, m.team1, m.team2, m.sets)
    ),
    (select min(s.starts_on) from public.group_seasons as s where s.group_id = p_group_id),
    -- A corrected quarter keeps its season even when no match is left in it,
    -- so get_group_seasons can show when it was corrected.
    (
      select min(private.quarter_first_day(c.year, c.quarter))
      from public.group_season_corrections as c
      where c.group_id = p_group_id
    )
  )
  into v_first;

  v_quarter := v_first;
  while v_quarter <= v_current loop
    select r.version, r.grace_days
    into v_row_rule, v_grace
    from public.season_rule_versions as r
    where r.version = coalesce(
      (select s.rule_version from public.group_seasons as s
       where s.group_id = p_group_id and s.starts_on = v_quarter),
      v_rule
    );

    v_starts_at := v_quarter::timestamp at time zone v_timezone;
    v_ends_at := private.quarter_ends_at(
      extract(year from v_quarter)::smallint, extract(quarter from v_quarter)::smallint, v_timezone
    );
    v_closes_at := private.quarter_ends_at(
      extract(year from v_quarter)::smallint, extract(quarter from v_quarter)::smallint, v_timezone, v_grace
    );
    v_status := case
      when v_quarter = v_current then 'active'
      when p_now < v_closes_at then 'closing'
      else 'closed'
    end;

    insert into public.group_seasons as s (
      group_id, year, quarter, starts_on, ends_on, timezone,
      starts_at, ends_at, closes_at, rule_version, status,
      backfilled_at, closed_at, created_at, updated_at
    )
    values (
      p_group_id,
      extract(year from v_quarter)::smallint,
      extract(quarter from v_quarter)::smallint,
      v_quarter,
      (v_quarter + interval '3 months' - interval '1 day')::date,
      v_timezone,
      v_starts_at, v_ends_at, v_closes_at, v_row_rule, v_status,
      case when p_now >= v_ends_at then p_now end,
      case when v_status = 'closed' then p_now end,
      p_now, p_now
    )
    on conflict (group_id, year, quarter) do update
    set timezone = excluded.timezone,
        starts_at = excluded.starts_at,
        ends_at = excluded.ends_at,
        closes_at = excluded.closes_at,
        status = private.later_season_status(s.status, excluded.status),
        closed_at = coalesce(s.closed_at, excluded.closed_at),
        updated_at = p_now
    -- Untouched rows keep their updated_at, so a no-op sync writes nothing.
    where (s.timezone, s.starts_at, s.ends_at, s.closes_at, s.status)
      is distinct from (
        excluded.timezone, excluded.starts_at, excluded.ends_at, excluded.closes_at,
        private.later_season_status(s.status, excluded.status)
      );

    v_quarter := (v_quarter + interval '3 months')::date;
  end loop;
end;
$$;

revoke all on function private.sync_group_seasons(uuid, timestamptz) from public, anon, authenticated;
