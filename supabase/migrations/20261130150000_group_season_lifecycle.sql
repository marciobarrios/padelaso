-- ============================================================
-- Group season lifecycle (MAR-233)
-- ============================================================
-- Approved rules: plans/seasons-elo-awards.md (MAR-232). Operations (preview,
-- deploy order, rollback): plans/season-lifecycle.md.
--
-- Adds:
--   * groups.timezone (IANA; Europe/Madrid for existing groups) and
--     groups.seasons_enabled (on by default, admin opt-out).
--   * matches.finished_at, the explicit completion marker. Rows inserted
--     without it are finished recordings (column default now()); live
--     scoring inserts null and public.finish_match() sets it. Legacy rows
--     with a played set are backfilled as finished.
--   * public.season_rule_versions: versioned season rules (v1 approved
--     2026-11-30).
--   * public.group_seasons: one row per calendar quarter in the group's
--     timezone, from the earliest eligible match's quarter through the
--     current quarter. At most one active season per group, no overlap.
--   * private.sync_group_seasons(): idempotent, concurrency-safe rollover,
--     run on read (get_group_seasons), on group creation and here as the
--     backfill. Nothing in this migration deletes or rewrites match data.
--
-- Safe to re-run: every step is guarded or idempotent.
-- ------------------------------------------------------------

create extension if not exists btree_gist with schema extensions;

-- ------------------------------------------------------------
-- Helpers
-- ------------------------------------------------------------

-- A canonical IANA zone name such as Europe/Madrid (or UTC). Rejects
-- abbreviations (CET), POSIX offsets (+01) and the posix/ and right/ copies.
create or replace function private.is_iana_timezone(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name is not null
    and (p_name = 'UTC' or (p_name like '%/%' and p_name not like 'posix/%' and p_name not like 'right/%'))
    and exists (select 1 from pg_catalog.pg_timezone_names as tz where tz.name = p_name);
$$;

-- At least one set where some games were played (not every set 0-0).
create or replace function private.has_played_set(p_sets jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.jsonb_typeof(p_sets) <> 'array' then false
    else exists (
      select 1
      from pg_catalog.jsonb_array_elements(p_sets) as item(value)
      where pg_catalog.jsonb_typeof(item.value) = 'object'
        and pg_catalog.jsonb_typeof(item.value -> 'team1Score') = 'number'
        and pg_catalog.jsonb_typeof(item.value -> 'team2Score') = 'number'
        and (item.value ->> 'team1Score')::numeric + (item.value ->> 'team2Score')::numeric > 0
    )
  end;
$$;

-- Counts for seasons (and Elo): finished, two teams of two, four distinct
-- players, at least one played set. Mirrors isSeasonEligible in
-- packages/domain/src/season-lifecycle.ts.
create or replace function private.match_is_season_eligible(
  p_finished_at timestamptz,
  p_team1 uuid[],
  p_team2 uuid[],
  p_sets jsonb
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_finished_at is not null
    and coalesce(pg_catalog.cardinality(p_team1), 0) = 2
    and coalesce(pg_catalog.cardinality(p_team2), 0) = 2
    and (
      select count(distinct player) = 4 and count(player) = 4
      from pg_catalog.unnest(p_team1 || p_team2) as player
    )
    and private.has_played_set(p_sets);
$$;

-- First local day of the calendar quarter that contains p_played_at in
-- p_timezone. Matches belong to seasons by when they were played
-- (matches.date), never by when they were recorded.
create or replace function private.season_quarter_start(p_played_at timestamptz, p_timezone text)
returns date
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.date_trunc('quarter', p_played_at at time zone p_timezone)::date;
$$;

-- Statuses only move forward: active -> closing -> closed.
create or replace function private.later_season_status(p_current text, p_computed text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when 'closed' in (p_current, p_computed) then 'closed'
    when 'closing' in (p_current, p_computed) then 'closing'
    else 'active'
  end;
$$;

revoke all on function private.later_season_status(text, text) from public, anon, authenticated;
revoke all on function private.is_iana_timezone(text) from public, anon, authenticated;
revoke all on function private.has_played_set(jsonb) from public, anon, authenticated;
revoke all on function private.match_is_season_eligible(timestamptz, uuid[], uuid[], jsonb) from public, anon, authenticated;
revoke all on function private.season_quarter_start(timestamptz, text) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Groups: timezone and opt-out
-- ------------------------------------------------------------
alter table public.groups
  add column if not exists timezone text not null default 'Europe/Madrid',
  add column if not exists seasons_enabled boolean not null default true;

-- A trigger rather than a check constraint: constraint functions run as the
-- writing role, so admins (authenticated) and the service role would need
-- EXECUTE on a private function. The trigger function runs as its owner.
create or replace function private.check_group_timezone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_iana_timezone(new.timezone) then
    raise exception 'Invalid IANA timezone: %', new.timezone using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_group_timezone() from public, anon, authenticated;

drop trigger if exists groups_timezone_iana on public.groups;
create trigger groups_timezone_iana
  before insert or update of timezone on public.groups
  for each row execute function private.check_group_timezone();

comment on column public.groups.timezone is
  'IANA zone that defines the group''s season quarters. Existing groups: Europe/Madrid; new groups: the creator''s device zone.';
comment on column public.groups.seasons_enabled is
  'Admin opt-out. Disabling hides season standings and awards and pauses grants; seasons keep rolling over and nothing is deleted.';

-- ------------------------------------------------------------
-- Matches: explicit completion marker
-- ------------------------------------------------------------
-- Legacy rows: approved rule, every match with a played set is finished.
-- Only when the column is first added: on a re-run, a null marks a match
-- that is being played live and must stay unfinished.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'matches' and column_name = 'finished_at'
  ) then
    alter table public.matches add column finished_at timestamptz;
    update public.matches
    set finished_at = created_at
    where private.has_played_set(sets);
  end if;
end;
$$;

-- From now on, an insert that does not mention finished_at is a finished
-- recording (wizard, create_match, MCP). Live scoring inserts null.
alter table public.matches alter column finished_at set default now();

comment on column public.matches.finished_at is
  'When the match was finished. Null while live scoring is in progress; only finished matches count for seasons.';

-- ------------------------------------------------------------
-- Versioned rules
-- ------------------------------------------------------------
create table if not exists public.season_rule_versions (
  version smallint primary key check (version >= 1),
  grace_days smallint not null check (grace_days between 0 and 31),
  win_points smallint not null check (win_points >= 0),
  draw_points smallint not null check (draw_points >= 0),
  loss_points smallint not null check (loss_points >= 0),
  approved_on date not null,
  reference text not null
);

insert into public.season_rule_versions (version, grace_days, win_points, draw_points, loss_points, approved_on, reference)
values (1, 7, 3, 2, 1, date '2026-11-30', 'plans/seasons-elo-awards.md (MAR-232)')
on conflict (version) do nothing;

alter table public.season_rule_versions enable row level security;
revoke all on table public.season_rule_versions from public, anon, authenticated;
grant select on table public.season_rule_versions to authenticated;

drop policy if exists "Season rules readable by signed-in users" on public.season_rule_versions;
create policy "Season rules readable by signed-in users"
  on public.season_rule_versions for select
  to authenticated
  using (true);

-- ------------------------------------------------------------
-- Seasons
-- ------------------------------------------------------------
create table if not exists public.group_seasons (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  year smallint not null check (year between 2000 and 9999),
  quarter smallint not null check (quarter between 1 and 4),
  -- First and last local calendar day of the quarter.
  starts_on date not null,
  ends_on date not null,
  -- The zone the instants below were computed in (the group's, at sync).
  timezone text not null,
  starts_at timestamptz not null,
  -- Exclusive: the first instant of the next quarter.
  ends_at timestamptz not null,
  -- ends_at plus the rule's grace days, in local calendar days.
  closes_at timestamptz not null,
  rule_version smallint not null references public.season_rule_versions (version),
  status text not null check (status in ('active', 'closing', 'closed')),
  -- Set when the season was created after it had ended (history backfill or
  -- a re-sync after a gap); the UI labels it "retroactive".
  backfilled_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint group_seasons_quarter_unique unique (group_id, year, quarter),
  constraint group_seasons_calendar_quarter check (
    starts_on = make_date(year, (quarter - 1) * 3 + 1, 1)
    and ends_on = (starts_on + interval '3 months' - interval '1 day')::date
  ),
  constraint group_seasons_instants_ordered check (starts_at < ends_at and ends_at <= closes_at),
  constraint group_seasons_closed_at check ((status = 'closed') = (closed_at is not null)),
  constraint group_seasons_no_overlap exclude using gist (
    group_id with =,
    daterange(starts_on, ends_on, '[]') with &&
  )
);

create unique index if not exists group_seasons_one_active
  on public.group_seasons (group_id)
  where status = 'active';

alter table public.group_seasons enable row level security;
revoke all on table public.group_seasons from public, anon, authenticated;
grant select on table public.group_seasons to authenticated;

drop policy if exists "Seasons viewable by group members" on public.group_seasons;
create policy "Seasons viewable by group members"
  on public.group_seasons for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

-- ------------------------------------------------------------
-- Rollover
-- ------------------------------------------------------------
-- Creates every missing quarter from the earliest eligible match (or the
-- current quarter, whichever is earlier) through the quarter containing
-- p_now, and moves statuses forward: the current quarter is active, the
-- previous one is closing until closes_at, everything older is closed.
--
-- Idempotent and safe under concurrency: a per-group advisory lock
-- serialises callers, inserts upsert on (group_id, year, quarter), and a
-- status never moves backwards (active -> closing -> closed), so retries and
-- races converge on the same rows. A timezone change re-times existing
-- seasons on the next sync. Seasons keep rolling over while the group has
-- seasons disabled, so re-enabling finds them complete.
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
    (select min(s.starts_on) from public.group_seasons as s where s.group_id = p_group_id)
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
    v_ends_at := (v_quarter + interval '3 months') at time zone v_timezone;
    v_closes_at := (v_quarter + interval '3 months' + pg_catalog.make_interval(days => v_grace)) at time zone v_timezone;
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

-- ------------------------------------------------------------
-- Read contract (web and native)
-- ------------------------------------------------------------
-- Brings the group's seasons up to date, then returns them oldest first with
-- the group's settings. Members only. Seasons are returned even while the
-- group has them disabled: clients hide them, the data stays.
create or replace function public.get_group_seasons(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_group public.groups;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select g.* into v_group
  from public.groups as g
  join public.group_members as gm on gm.group_id = g.id and gm.user_id = v_user_id
  where g.id = p_group_id;

  if not found then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;

  perform private.sync_group_seasons(p_group_id, now());

  return jsonb_build_object(
    'groupId', v_group.id,
    'timezone', v_group.timezone,
    'seasonsEnabled', v_group.seasons_enabled,
    'seasons', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'year', s.year,
        'quarter', s.quarter,
        'startsOn', s.starts_on,
        'endsOn', s.ends_on,
        'timezone', s.timezone,
        'startsAt', s.starts_at,
        'endsAt', s.ends_at,
        'closesAt', s.closes_at,
        'ruleVersion', s.rule_version,
        'status', s.status,
        'backfilledAt', s.backfilled_at,
        'closedAt', s.closed_at
      ) order by s.starts_on)
      from public.group_seasons as s
      where s.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_group_seasons(uuid) from public, anon, authenticated;
grant execute on function public.get_group_seasons(uuid) to authenticated;

-- ------------------------------------------------------------
-- Write contracts
-- ------------------------------------------------------------
-- Ends live scoring. Idempotent: a finished match keeps its first finish
-- time. Runs as the caller, so the matches update policy (group members)
-- decides who may finish. In the same transaction, the caller's Shortcut
-- token stops pointing at the match, so it cannot score it any more.
create or replace function public.finish_match(p_match_id uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_finished_at timestamptz;
begin
  update public.matches as m
  set finished_at = coalesce(m.finished_at, now())
  where m.id = p_match_id
  returning m.finished_at into v_finished_at;

  if not found then
    raise exception 'Match not found' using errcode = 'P0002';
  end if;

  update public.score_tokens as t
  set current_match_id = null
  where t.created_by = (select auth.uid())
    and t.current_match_id = p_match_id;

  return v_finished_at;
end;
$$;

revoke all on function public.finish_match(uuid) from public, anon, authenticated;
grant execute on function public.finish_match(uuid) to authenticated;

-- New groups take the creator's device zone; anything that is not a valid
-- IANA name falls back to Europe/Madrid. Old clients that omit it get the
-- fallback too. The group starts with its current quarter active.
drop function if exists public.create_group(text, text, text);

create or replace function public.create_group(
  group_name text,
  group_emoji text,
  group_invite_code text,
  group_timezone text default null
)
returns public.groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  new_group public.groups;
begin
  if request_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.groups (name, emoji, invite_code, created_by, timezone)
  values (
    group_name,
    group_emoji,
    group_invite_code,
    request_user_id,
    case when private.is_iana_timezone(group_timezone) then group_timezone else 'Europe/Madrid' end
  )
  returning * into new_group;

  insert into public.group_members (group_id, user_id, role)
  values (new_group.id, request_user_id, 'admin');

  perform private.sync_group_seasons(new_group.id, now());

  return new_group;
end;
$$;

revoke all on function public.create_group(text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_group(text, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- Backfill: every existing group, from its earliest eligible quarter
-- through the current partial quarter.
-- ------------------------------------------------------------
do $$
begin
  perform private.sync_group_seasons(g.id, now()) from public.groups as g;
end;
$$;
