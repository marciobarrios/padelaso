-- ============================================================
-- Season closure snapshots (MAR-240)
-- ============================================================
-- Rules: plans/seasons-elo-awards.md ("Season closure, corrections and
-- audit"), approved 30 November 2026. A quarter closes 7 local days after it
-- ends; at closure its final standings, champions, podium and awards are
-- kept as they stand, and later corrections add versions instead of
-- rewriting them.
--
--   * public.group_season_snapshots: one row per version per closed quarter:
--     its final table and every award (champion and podium included).
--     Version 1 is the closure: 'closure' when the season closed on time,
--     'retroactive' when it was backfilled or closed while seasons were
--     disabled. Each correction record of the
--     quarter (group_season_corrections) adds the next version, kind
--     'correction', linked to that record. Rows are never updated.
--   * private.close_group_seasons: the closure step. There is no scheduler:
--     it runs on every get_group_seasons read, every refresh and before
--     seasons are switched on or off. It syncs the seasons and takes version 1
--     of every closed season without one, under the projection lock, so the
--     standings and awards it copies are the committed, current ones. A
--     unique key makes a second closure of the same quarter impossible, so
--     retries and races converge on one snapshot.
--   * No backfill: quarters that closed before this migration are snapshotted,
--     as retroactive, by each group's next read or refresh.
--
-- Lock order: the projection lock, then the season lock (as
-- refresh_group_projections already did). Match triggers take only the
-- projection lock.
--
-- Operations and rollback: plans/competition-projections.md.
-- Safe to re-run: every step is guarded or idempotent. It writes no data.
-- ------------------------------------------------------------

create table if not exists public.group_season_snapshots (
  group_id uuid not null references public.groups (id) on delete cascade,
  year smallint not null check (year between 2000 and 9999),
  quarter smallint not null check (quarter between 1 and 4),
  -- 1 at closure, then 2, 3… one per correction of the closed quarter.
  version integer not null check (version >= 1),
  kind text not null check (kind in ('closure', 'retroactive', 'correction')),
  -- The correction record a later version follows; null for version 1.
  correction_id uuid references public.group_season_corrections (id) on delete cascade,
  rule_version smallint not null references public.season_rule_versions (version),
  projection_version smallint not null,
  -- The full table: [{playerId, rank, matches, wins, draws, losses, points,
  -- gamesFor, gamesAgainst}], by rank then player. Empty for a quarter
  -- without eligible matches.
  standings jsonb not null check (pg_catalog.jsonb_typeof(standings) = 'array'),
  -- Every award of the quarter: [{award, playerId, weekStart, evidence, grantedAt}].
  -- The champion and podium are its champion and podium holders (rank and
  -- points in the evidence); nobody meeting the minimum leaves them vacant.
  awards jsonb not null check (pg_catalog.jsonb_typeof(awards) = 'array'),
  taken_at timestamptz not null default pg_catalog.now(),
  constraint group_season_snapshots_pkey primary key (group_id, year, quarter, version),
  constraint group_season_snapshots_kind check ((version = 1) = (kind <> 'correction')),
  constraint group_season_snapshots_correction check ((kind = 'correction') = (correction_id is not null))
);

comment on table public.group_season_snapshots is
  'Versioned snapshots of closed quarters (MAR-240): version 1 at closure, one more per correction. Written only by the database; never updated.';

alter table public.group_season_snapshots enable row level security;
-- service_role too: only the closure and the correction trigger write.
revoke all on table public.group_season_snapshots from public, anon, authenticated, service_role;
grant select on table public.group_season_snapshots to service_role;
grant select on table public.group_season_snapshots to authenticated;

drop policy if exists "Season snapshots viewable by group members" on public.group_season_snapshots;
create policy "Season snapshots viewable by group members"
  on public.group_season_snapshots for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

-- History is appended, never rewritten: not even the owner can update a row.
create or replace function private.reject_snapshot_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Season snapshots cannot be changed; a correction adds a version'
    using errcode = '55000';
end;
$$;

revoke all on function private.reject_snapshot_update() from public, anon, authenticated;

drop trigger if exists group_season_snapshots_immutable on public.group_season_snapshots;
create trigger group_season_snapshots_immutable
  before update on public.group_season_snapshots
  for each row execute function private.reject_snapshot_update();

-- ------------------------------------------------------------
-- What a snapshot holds
-- ------------------------------------------------------------
-- A quarter's stored standings and awards, as kept in a snapshot. They must
-- be current: callers hold the group's projection lock.
create or replace function private.season_snapshot_content(p_group_id uuid, p_year smallint, p_quarter smallint)
returns table (standings jsonb, awards jsonb)
language sql
stable
set search_path = ''
as $$
  select
    coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'playerId', s.player_id, 'rank', s.rank, 'matches', s.matches, 'wins', s.wins,
          'draws', s.draws, 'losses', s.losses, 'points', s.points,
          'gamesFor', s.games_for, 'gamesAgainst', s.games_against
        ) order by s.rank, s.player_id
      )
      from public.group_season_standings as s
      where s.group_id = p_group_id and s.year = p_year and s.quarter = p_quarter
    ), '[]'::jsonb),
    coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'award', a.award, 'playerId', a.player_id, 'weekStart', a.week_start,
          'evidence', a.evidence, 'grantedAt', a.granted_at
        ) order by a.award, a.player_id, a.week_start
      )
      from public.group_season_awards as a
      where a.group_id = p_group_id and a.year = p_year and a.quarter = p_quarter
    ), '[]'::jsonb);
$$;

revoke all on function private.season_snapshot_content(uuid, smallint, smallint) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Closure
-- ------------------------------------------------------------
-- Season rollover and closure for one group: sync the seasons, then take
-- version 1 of every closed season without one, unless the group has seasons
-- disabled (closures pause; the first one after re-enabling is retroactive).
-- There is no scheduler, so a quarter closes on the first read or refresh
-- after its closes_at; until then nobody sees it closed, as in its grace days,
-- and changes to it are in version 1 (and in their correction records).
--
-- Almost every read has nothing to close (quarters close four times a year):
-- it only syncs, as before, without waiting for match writes. A closure is
-- due when a season past its closes_at has no snapshot, or no season covers
-- p_now yet (the sync is about to roll a quarter over). Quarters a sync adds
-- further back (an old match recorded) close on the next read.
-- Returns the snapshots taken.
create or replace function private.close_group_seasons(p_group_id uuid, p_now timestamptz default pg_catalog.now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_closed uuid[];
  v_taken integer;
begin
  if not exists (
    select 1 from public.groups as g
    where g.id = p_group_id
      and g.seasons_enabled
      and (
        exists (
          select 1 from public.group_seasons as s
          where s.group_id = g.id and s.closes_at <= p_now
            and not exists (
              select 1 from public.group_season_snapshots as x
              where x.group_id = s.group_id and x.year = s.year and x.quarter = s.quarter
            )
        )
        or not exists (select 1 from public.group_seasons as s where s.group_id = g.id and s.ends_at > p_now)
      )
  ) then
    perform private.sync_group_seasons(p_group_id, p_now);
    return 0;
  end if;

  -- The replay's lock, before the season lock (the order refresh uses): no
  -- standings or awards change until this commits.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('group_projections:' || p_group_id::text, 0)
  );

  -- Seasons already closed got no snapshot when they closed: seasons were
  -- disabled then (see groups_close_seasons_before_toggle).
  v_closed := array(
    select s.id from public.group_seasons as s where s.group_id = p_group_id and s.status = 'closed'
  );
  perform private.sync_group_seasons(p_group_id, p_now);

  insert into public.group_season_snapshots (
    group_id, year, quarter, version, kind, rule_version, projection_version, standings, awards, taken_at
  )
  select s.group_id, s.year, s.quarter, 1,
    -- On time: the season existed before it ended and closes in this call.
    case when s.backfilled_at is not null or s.id = any (v_closed) then 'retroactive' else 'closure' end,
    s.rule_version, private.competition_projection_version(),
    c.standings, c.awards, p_now
  from public.group_seasons as s
  join public.groups as g on g.id = s.group_id
  cross join lateral private.season_snapshot_content(s.group_id, s.year, s.quarter) as c
  where s.group_id = p_group_id
    and s.status = 'closed'
    and g.seasons_enabled
    and not exists (
      select 1 from public.group_season_snapshots as x
      where x.group_id = s.group_id and x.year = s.year and x.quarter = s.quarter
    )
  on conflict (group_id, year, quarter, version) do nothing;

  get diagnostics v_taken = row_count;
  return v_taken;
end;
$$;

revoke all on function private.close_group_seasons(uuid, timestamptz) from public, anon, authenticated;

-- Switching seasons on or off first brings the seasons up to date under the
-- old setting: switching off takes the closures that were due while on, and
-- switching on records that the quarters closed in between closed while off,
-- so their snapshots are retroactive.
create or replace function private.close_seasons_before_toggle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.close_group_seasons(old.id, pg_catalog.now());
  return new;
end;
$$;

revoke all on function private.close_seasons_before_toggle() from public, anon, authenticated;

drop trigger if exists groups_close_seasons_before_toggle on public.groups;
create trigger groups_close_seasons_before_toggle
  before update of seasons_enabled on public.groups
  for each row
  when (old.seasons_enabled is distinct from new.seasons_enabled)
  execute function private.close_seasons_before_toggle();

-- ------------------------------------------------------------
-- Corrections add a version
-- ------------------------------------------------------------
-- The replay writes a correction record after the new standings and awards,
-- under the projection lock. When the quarter already has a snapshot, the
-- record's result becomes its next version; earlier versions stay as taken.
-- A quarter corrected before its closure (grace days, or seasons disabled)
-- has no snapshot yet: its closure takes the corrected result.
create or replace function private.snapshot_corrected_season()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_season_snapshots (
    group_id, year, quarter, version, kind, correction_id, rule_version, projection_version,
    standings, awards, taken_at
  )
  select new.group_id, new.year, new.quarter, x.version + 1, 'correction', new.id,
    coalesce(new.rule_version, x.rule_version), new.projection_version,
    c.standings, c.awards, new.corrected_at
  from (
    select s.version, s.rule_version
    from public.group_season_snapshots as s
    where s.group_id = new.group_id and s.year = new.year and s.quarter = new.quarter
    order by s.version desc
    limit 1
  ) as x
  cross join lateral private.season_snapshot_content(new.group_id, new.year, new.quarter) as c
  on conflict (group_id, year, quarter, version) do nothing;
  return null;
end;
$$;

revoke all on function private.snapshot_corrected_season() from public, anon, authenticated;

drop trigger if exists group_season_corrections_snapshot on public.group_season_corrections;
create trigger group_season_corrections_snapshot
  after insert on public.group_season_corrections
  for each row execute function private.snapshot_corrected_season();

-- ------------------------------------------------------------
-- Callers: every read and every refresh closes what is due
-- ------------------------------------------------------------
-- As in 20261201140000_audit_closed_season_corrections.sql; the season sync
-- is now the closure step. Same signature, payload and grants.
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

  perform private.close_group_seasons(p_group_id, now());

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
        'closedAt', s.closed_at,
        'correctedAt', (
          select max(c.corrected_at) from public.group_season_corrections as c
          where c.group_id = s.group_id and c.year = s.year and c.quarter = s.quarter
        )
      ) order by s.starts_on)
      from public.group_seasons as s
      where s.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_group_seasons(uuid) from public, anon, authenticated;
grant execute on function public.get_group_seasons(uuid) to authenticated;

-- As in 20261201160000_group_season_awards.sql, with the closure in place of
-- the season sync: a rebuild takes any snapshot that is due from the
-- projection as it stood, then replays. Same signature, result and grants.
create or replace function public.refresh_group_projections(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stored public.group_projections;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('group_projections:' || p_group_id::text, 0)
  );

  if not exists (select 1 from public.groups as g where g.id = p_group_id) then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;

  -- Quarters must exist with their rule versions before standings use them.
  perform private.close_group_seasons(p_group_id, pg_catalog.now());
  perform private.replay_group_projections(p_group_id);

  select p.* into v_stored from public.group_projections as p where p.group_id = p_group_id;
  return pg_catalog.jsonb_build_object(
    'groupId', p_group_id,
    'projectionVersion', v_stored.projection_version,
    'eligibleMatches', v_stored.eligible_matches,
    'ratingEvents', v_stored.rating_events,
    'standings', v_stored.standings,
    'awards', v_stored.awards
  );
end;
$$;

revoke all on function public.refresh_group_projections(uuid) from public, anon, authenticated;
grant execute on function public.refresh_group_projections(uuid) to service_role;
