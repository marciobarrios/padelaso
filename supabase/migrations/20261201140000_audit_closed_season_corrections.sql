-- ============================================================
-- Audit corrections to closed seasons (MAR-255, slice 3 of MAR-237)
-- ============================================================
-- Slice 2 (20261201120000_replay_projections_on_match_mutation.sql) replays a
-- group's standings on every match change, including quarters that have
-- already ended. This keeps a record of every such correction:
--
--   * public.group_season_corrections: one row each time a replay changes the
--     stored standings of a quarter that has ended (closing or closed). It
--     records the quarter, a per-quarter version, what triggered it (the
--     kind of change and the matches), who made it (auth.uid(), null for the
--     service role or the database), when, and the old and new champions
--     and podium. A replay that leaves the quarter's standings as they were
--     writes nothing.
--   * private.replay_group_projections compares each ended quarter's
--     standings before and after, in the same transaction and under the same
--     group lock, so a rollback or a retry never leaves a stray record.
--   * get_group_seasons returns correctedAt per season (the latest
--     correction), so clients can show "corrected on <date>".
--
-- The first replay of a group (no stored projection yet) is not a
-- correction: nobody has seen those standings. Awards (MAR-239, MAR-240)
-- plug in on the same record; see plans/competition-projections.md.
--
-- Operations and rollback: plans/competition-projections.md.
-- Safe to re-run: every step is guarded or idempotent. It writes no match,
-- player or group data, and no projection changes, so it creates no records.
-- ------------------------------------------------------------

create table if not exists public.group_season_corrections (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  year smallint not null check (year between 2000 and 9999),
  quarter smallint not null check (quarter between 1 and 4),
  -- 1, 2, 3… per quarter of a group, in the order the corrections happened.
  version integer not null check (version >= 1),
  -- The quarter's status when it was corrected: closing (grace days) or closed.
  season_status text not null check (season_status in ('closing', 'closed')),
  cause text not null check (
    cause in ('match_insert', 'match_update', 'match_delete', 'group_timezone', 'refresh')
  ),
  -- The matches the triggering statement changed (empty for a timezone change or a refresh).
  match_ids uuid[] not null default '{}',
  -- auth.uid() of whoever made the change; null for the service role or the database.
  -- No foreign key: the audit outlives the account.
  changed_by uuid,
  corrected_at timestamptz not null default pg_catalog.now(),
  -- Rank 1 (co-champions on an exact tie). Empty when the quarter had no standings.
  old_champions uuid[] not null,
  new_champions uuid[] not null,
  -- Ranks 1 to 3: [{"playerId", "rank", "points"}], by rank then player.
  old_podium jsonb not null check (pg_catalog.jsonb_typeof(old_podium) = 'array'),
  new_podium jsonb not null check (pg_catalog.jsonb_typeof(new_podium) = 'array'),
  rule_version smallint references public.season_rule_versions (version),
  projection_version smallint not null,
  constraint group_season_corrections_version_unique unique (group_id, year, quarter, version)
);

comment on table public.group_season_corrections is
  'One row per change to the standings of an ended (closing or closed) quarter, written by the projection replay (MAR-255).';

alter table public.group_season_corrections enable row level security;
-- service_role too: only the replay writes, under the group lock.
revoke all on table public.group_season_corrections from public, anon, authenticated, service_role;
grant select on table public.group_season_corrections to service_role;
grant select on table public.group_season_corrections to authenticated;

drop policy if exists "Season corrections viewable by group members" on public.group_season_corrections;
create policy "Season corrections viewable by group members"
  on public.group_season_corrections for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

-- First local day of a quarter, as group_seasons.starts_on.
create or replace function private.quarter_first_day(p_year smallint, p_quarter smallint)
returns date
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.make_date(p_year, (p_quarter - 1) * 3 + 1, 1);
$$;

revoke all on function private.quarter_first_day(smallint, smallint) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Standings of the ended quarters, to compare before and after a replay
-- ------------------------------------------------------------
-- One row per quarter that has ended by p_now in p_timezone and has stored
-- standings, limited to p_quarters (first local days) unless it is null.
-- standings holds what a correction can change, by player; podium and
-- champions are derived from it.
create or replace function private.ended_season_standings(
  p_group_id uuid,
  p_timezone text,
  p_now timestamptz,
  p_quarters date[] default null
)
returns table (year smallint, quarter smallint, rule_version smallint, standings jsonb)
language sql
stable
set search_path = ''
as $$
  select s.year, s.quarter, max(s.rule_version)::smallint,
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'playerId', s.player_id, 'rank', s.rank, 'matches', s.matches, 'wins', s.wins,
        'draws', s.draws, 'losses', s.losses, 'points', s.points,
        'gamesFor', s.games_for, 'gamesAgainst', s.games_against
      ) order by s.player_id
    )
  from public.group_season_standings as s
  where s.group_id = p_group_id
    and (p_quarters is null or private.quarter_first_day(s.year, s.quarter) = any (p_quarters))
    and ((private.quarter_first_day(s.year, s.quarter) + interval '3 months')::timestamp
      at time zone p_timezone) <= p_now
  group by s.year, s.quarter;
$$;

revoke all on function private.ended_season_standings(uuid, text, timestamptz, date[])
  from public, anon, authenticated;

-- Ranks 1 to 3 of a standings snapshot, as stored in a correction.
create or replace function private.season_podium(p_standings jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('playerId', e.value -> 'playerId', 'rank', e.value -> 'rank', 'points', e.value -> 'points')
      order by (e.value ->> 'rank')::integer, e.value ->> 'playerId'
    ),
    '[]'::jsonb
  )
  from pg_catalog.jsonb_array_elements(coalesce(p_standings, '[]'::jsonb)) as e(value)
  where (e.value ->> 'rank')::integer <= 3;
$$;

revoke all on function private.season_podium(jsonb) from public, anon, authenticated;

create or replace function private.season_champions(p_standings jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg((e.value ->> 'playerId')::uuid order by e.value ->> 'playerId'), '{}')
  from pg_catalog.jsonb_array_elements(coalesce(p_standings, '[]'::jsonb)) as e(value)
  where (e.value ->> 'rank')::integer = 1;
$$;

revoke all on function private.season_champions(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Replay, now recording corrections
-- ------------------------------------------------------------
-- As in slice 2, plus p_cause and p_match_ids (what triggered the replay,
-- for the audit). The new arguments change the signature, so the old
-- function goes first; callers resolve it by name at run time.
drop function if exists private.replay_group_projections(uuid, timestamptz, timestamptz, uuid, timestamptz[]);

create or replace function private.replay_group_projections(
  p_group_id uuid,
  p_from_date timestamptz default null,
  p_from_created_at timestamptz default null,
  p_from_id uuid default null,
  p_dates timestamptz[] default null,
  p_cause text default 'refresh',
  p_match_ids uuid[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version smallint := private.competition_projection_version();
  v_now timestamptz := pg_catalog.now();
  v_actor uuid := (select auth.uid());
  v_timezone text;
  v_stored public.group_projections;
  v_full boolean := p_from_date is null;
  v_matches private.replay_match[];
  v_match private.replay_match;
  v_count integer;
  v_start integer := 0;
  v_quarters date[];
  v_seed_players uuid[];
  v_seed_ratings double precision[];
  v_seed_counts integer[];
  v_events integer;
  v_standings integer;
  v_ended_before jsonb;
  -- A group's first replay has nothing to correct: nobody has seen its standings.
  v_audit boolean;
begin
  -- The same lock as refresh_group_projections: one replay per group at a time.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('group_projections:' || p_group_id::text, 0)
  );

  select g.timezone into v_timezone from public.groups as g where g.id = p_group_id;
  if not found then
    return;
  end if;

  select p.* into v_stored from public.group_projections as p where p.group_id = p_group_id;
  v_full := v_full
    or v_stored.group_id is null
    or v_stored.projection_version <> v_version
    or v_stored.timezone <> v_timezone;
  v_audit := v_stored.group_id is not null;

  -- One read, one snapshot. Under the lock, no other replay-relevant change
  -- to this group can commit until this transaction ends.
  v_matches := private.group_replay_matches(p_group_id);
  v_count := pg_catalog.cardinality(v_matches);

  if not v_full then
    -- 0-based position of the first match to replay.
    while v_start < v_count loop
      v_match := v_matches[v_start + 1];
      exit when (v_match.played_at, v_match.created_at, v_match.id) >= (p_from_date, p_from_created_at, p_from_id);
      v_start := v_start + 1;
    end loop;

    -- The kept history must be exactly the matches before that position, four
    -- rows each, ending with the match just before it. Otherwise (drift, a
    -- manual edit) replay everything.
    v_full := v_start > 0 and not (
      (select count(*) from public.group_rating_events as r
       where r.group_id = p_group_id and r.sequence < v_start) = 4 * v_start
      and exists (
        select 1 from public.group_rating_events as r
        where r.group_id = p_group_id and r.sequence = v_start - 1 and r.match_id = (v_matches[v_start]).id
      )
    );
  end if;

  if v_full then
    v_start := 0;
  end if;

  -- Each player's rating and match count after their latest kept match.
  select
    coalesce(pg_catalog.array_agg(s.player_id order by s.player_id), '{}'),
    coalesce(pg_catalog.array_agg(s.rating_after order by s.player_id), '{}'),
    coalesce(pg_catalog.array_agg(s.match_number order by s.player_id), '{}')
  into v_seed_players, v_seed_ratings, v_seed_counts
  from (
    select distinct on (r.player_id) r.player_id, r.rating_after, r.match_number
    from public.group_rating_events as r
    where r.group_id = p_group_id and r.sequence < v_start
    order by r.player_id, r.sequence desc
  ) as s;

  delete from public.group_rating_events where group_id = p_group_id and sequence >= v_start;
  insert into public.group_rating_events (
    group_id, match_id, player_id, sequence, team, result, actual, played_at,
    team_rating, opponent_rating, expected, k, provisional, match_number,
    rating_before, rating_after, projection_version
  )
  select p_group_id, e.match_id, e.player_id, e.sequence, e.team, e.result, e.actual, e.played_at,
    e.team_rating, e.opponent_rating, e.expected, e.k, e.provisional, e.match_number,
    e.rating_before, e.rating_after, v_version
  from private.compute_group_rating_events(
    v_matches[v_start + 1:v_count], v_start, v_seed_players, v_seed_ratings, v_seed_counts
  ) as e;

  -- Quarters are independent: recompute only those a changed match left or
  -- entered, or every quarter in a full replay.
  if not v_full then
    v_quarters := array(
      select distinct private.season_quarter_start(d.value, v_timezone)
      from pg_catalog.unnest(p_dates) as d(value)
    );
  end if;

  -- The ended quarters' standings before the replay.
  if v_audit then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(b)), '[]'::jsonb) into v_ended_before
    from private.ended_season_standings(p_group_id, v_timezone, v_now, v_quarters) as b;
  end if;

  delete from public.group_season_standings as s
  where s.group_id = p_group_id
    and (v_full or private.quarter_first_day(s.year, s.quarter) = any (v_quarters));
  insert into public.group_season_standings (
    group_id, year, quarter, player_id, rank, matches, wins, draws, losses,
    points, games_for, games_against, rule_version, projection_version
  )
  select p_group_id, s.year, s.quarter, s.player_id, s.rank, s.matches, s.wins, s.draws, s.losses,
    s.points, s.games_for, s.games_against, s.rule_version, v_version
  from private.compute_group_season_standings(
    p_group_id,
    case when v_full then v_matches
      else array(select m from pg_catalog.unnest(v_matches) as m where m.quarter_start = any (v_quarters))
    end
  ) as s;

  -- Audit every ended quarter whose standings the replay changed.
  if v_audit then
    insert into public.group_season_corrections (
      group_id, year, quarter, version, season_status, cause, match_ids, changed_by, corrected_at,
      old_champions, new_champions, old_podium, new_podium, rule_version, projection_version
    )
    select p_group_id, c.year, c.quarter,
      coalesce((
        select max(x.version) from public.group_season_corrections as x
        where x.group_id = p_group_id and x.year = c.year and x.quarter = c.quarter
      ), 0) + 1,
      -- Seasons sync on read, so the row may lag: without it, the quarter's
      -- rules give the grace days, as in sync_group_seasons.
      case when v_now >= coalesce(
        gs.closes_at,
        ((private.quarter_first_day(c.year, c.quarter) + interval '3 months'
          + pg_catalog.make_interval(days => r.grace_days))::timestamp at time zone v_timezone)
      ) then 'closed' else 'closing' end,
      p_cause, coalesce(p_match_ids, '{}'), v_actor, v_now,
      private.season_champions(c.old_standings), private.season_champions(c.new_standings),
      private.season_podium(c.old_standings), private.season_podium(c.new_standings),
      c.rule_version, v_version
    from (
      select coalesce(a.year, b.year) as year, coalesce(a.quarter, b.quarter) as quarter,
        coalesce(a.rule_version, b.rule_version) as rule_version,
        b.standings as old_standings, a.standings as new_standings
      from pg_catalog.jsonb_to_recordset(v_ended_before)
        as b(year smallint, quarter smallint, rule_version smallint, standings jsonb)
      full join private.ended_season_standings(p_group_id, v_timezone, v_now, v_quarters) as a
        on a.year = b.year and a.quarter = b.quarter
      where a.standings is distinct from b.standings
    ) as c
    left join public.group_seasons as gs
      on gs.group_id = p_group_id and gs.year = c.year and gs.quarter = c.quarter
    left join public.season_rule_versions as r on r.version = c.rule_version
    order by c.year, c.quarter;
  end if;

  select count(*)::integer into v_events from public.group_rating_events where group_id = p_group_id;
  select count(*)::integer into v_standings from public.group_season_standings where group_id = p_group_id;

  -- As in a refresh: the row changes only when what it records changes.
  insert into public.group_projections as p (
    group_id, projection_version, timezone, eligible_matches, rating_events, standings, refreshed_at
  )
  values (p_group_id, v_version, v_timezone, v_count, v_events, v_standings, v_now)
  on conflict (group_id) do update
  set projection_version = excluded.projection_version,
      timezone = excluded.timezone,
      eligible_matches = excluded.eligible_matches,
      rating_events = excluded.rating_events,
      standings = excluded.standings,
      refreshed_at = excluded.refreshed_at
  where (p.projection_version, p.timezone, p.eligible_matches, p.rating_events, p.standings)
    is distinct from (
      excluded.projection_version, excluded.timezone, excluded.eligible_matches,
      excluded.rating_events, excluded.standings
    );
end;
$$;

revoke all on function private.replay_group_projections(uuid, timestamptz, timestamptz, uuid, timestamptz[], text, uuid[])
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Triggers pass what changed
-- ------------------------------------------------------------
-- As in slice 2, plus the cause (the statement's operation) and the changed
-- matches' ids.
create or replace function private.replay_projections_after_match_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.matches[] := '{}';
  v_new public.matches[] := '{}';
  v_group record;
begin
  -- Each trigger declares only the transition tables its event has.
  if tg_op in ('UPDATE', 'DELETE') then
    select coalesce(pg_catalog.array_agg(o), '{}') into v_old from old_rows as o;
  end if;
  if tg_op in ('UPDATE', 'INSERT') then
    select coalesce(pg_catalog.array_agg(n), '{}') into v_new from new_rows as n;
  end if;

  for v_group in
    with old_eligible as (
      select m.group_id, m.id, m.date, m.created_at, m.team1, m.team2, m.sets
      from pg_catalog.unnest(v_old) as m
      where private.match_is_season_eligible(m.finished_at, m.team1, m.team2, m.sets)
    ),
    new_eligible as (
      select m.group_id, m.id, m.date, m.created_at, m.team1, m.team2, m.sets
      from pg_catalog.unnest(v_new) as m
      where private.match_is_season_eligible(m.finished_at, m.team1, m.team2, m.sets)
    ),
    changed as (
      (select * from old_eligible except select * from new_eligible)
      union all
      (select * from new_eligible except select * from old_eligible)
    )
    select
      c.group_id,
      (pg_catalog.array_agg(c.date order by c.date, c.created_at, c.id))[1] as from_date,
      (pg_catalog.array_agg(c.created_at order by c.date, c.created_at, c.id))[1] as from_created_at,
      (pg_catalog.array_agg(c.id order by c.date, c.created_at, c.id))[1] as from_id,
      pg_catalog.array_agg(c.date) as dates,
      pg_catalog.array_agg(distinct c.id) as match_ids
    from changed as c
    group by c.group_id
    order by c.group_id
  loop
    perform private.replay_group_projections(
      v_group.group_id, v_group.from_date, v_group.from_created_at, v_group.from_id, v_group.dates,
      'match_' || pg_catalog.lower(tg_op), v_group.match_ids
    );
  end loop;

  return null;
end;
$$;

revoke all on function private.replay_projections_after_match_change() from public, anon, authenticated;

create or replace function private.replay_projections_after_timezone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.replay_group_projections(new.id, p_cause => 'group_timezone');
  return null;
end;
$$;

revoke all on function private.replay_projections_after_timezone_change() from public, anon, authenticated;

-- ------------------------------------------------------------
-- Seasons show when they were last corrected
-- ------------------------------------------------------------
-- As in 20261130150000_group_season_lifecycle.sql, plus correctedAt: the
-- latest correction's time, or null.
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
