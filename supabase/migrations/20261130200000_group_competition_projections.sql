-- ============================================================
-- Persisted competition projections (MAR-253, slice 1 of MAR-237)
-- ============================================================
-- Rules: plans/seasons-elo-awards.md (approved 2026-11-30). Operations
-- (preview, reconcile, retry, rollback): plans/competition-projections.md.
--
-- Adds, per group, a server-side replay of the group's full eligible match
-- history into stored projections:
--   * public.group_rating_events: one row per player per eligible match,
--     the doubles Elo change (mirrors computeGroupElo in
--     packages/domain/src/elo.ts). Ratings are stored at full precision;
--     readers round them like roundRating.
--   * public.group_season_standings: one row per player per quarter, the
--     season table (mirrors computeSeasons in packages/domain/src/seasons.ts).
--   * public.group_projections: per group, the projection version and what
--     the last replay wrote.
--   * public.refresh_group_projections(group): replays one group and replaces
--     its rows. public.reconcile_group_projections(group): compares the
--     stored rows with a fresh replay without writing (preview and check).
--     Both are for the service role only.
--
-- The replay reads the group's history once, in one snapshot, ordered by
-- matches.date, then created_at (microseconds, as stored), then id. It never
-- writes match data. Keeping projections current on every match mutation is
-- MAR-254; until then they are refreshed by calling refresh_group_projections.
--
-- Safe to re-run: every step is guarded or idempotent, and the backfill
-- produces the same rows each time.
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- Replay input
-- ------------------------------------------------------------
-- What the replay needs from one eligible match: who played, when, the
-- quarter it belongs to in the group's timezone, and its set and game totals.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_type as t
    join pg_catalog.pg_namespace as n on n.oid = t.typnamespace
    where n.nspname = 'private' and t.typname = 'replay_match'
  ) then
    create type private.replay_match as (
      id uuid,
      played_at timestamptz,
      quarter_start date,
      team1 uuid[],
      team2 uuid[],
      team1_sets integer,
      team2_sets integer,
      team1_games integer,
      team2_games integer
    );
  end if;
end;
$$;

-- The group's eligible matches in replay order, read in one statement (one
-- snapshot). Only the columns the replay needs.
create or replace function private.group_replay_matches(p_group_id uuid)
returns private.replay_match[]
language sql
stable
set search_path = ''
as $$
  select coalesce(
    pg_catalog.array_agg(
      row(
        m.id, m.date, private.season_quarter_start(m.date, g.timezone), m.team1, m.team2,
        tally.team1_sets, tally.team2_sets, tally.team1_games, tally.team2_games
      )::private.replay_match
      order by m.date, m.created_at, m.id
    ),
    '{}'
  )
  from public.matches as m
  join public.groups as g on g.id = m.group_id
  cross join lateral (
    -- Sets won: more games in the set. Games: summed over every set.
    select
      count(*) filter (where s.team1 > s.team2)::integer as team1_sets,
      count(*) filter (where s.team2 > s.team1)::integer as team2_sets,
      coalesce(sum(s.team1), 0)::integer as team1_games,
      coalesce(sum(s.team2), 0)::integer as team2_games
    from (
      select
        case when pg_catalog.jsonb_typeof(item.value -> 'team1Score') = 'number'
          then (item.value ->> 'team1Score')::numeric end as team1,
        case when pg_catalog.jsonb_typeof(item.value -> 'team2Score') = 'number'
          then (item.value ->> 'team2Score')::numeric end as team2
      from pg_catalog.jsonb_array_elements(m.sets) as item(value)
    ) as s
  ) as tally
  where m.group_id = p_group_id
    and private.match_is_season_eligible(m.finished_at, m.team1, m.team2, m.sets);
$$;

revoke all on function private.group_replay_matches(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Elo replay (computeGroupElo)
-- ------------------------------------------------------------
-- Every player starts at 1500. Team rating = mean of its two players.
-- Expected = 1 / (1 + 10^((opponents - team) / 400)). K = 64 while the
-- player has fewer than 10 prior eligible matches, then 32. Win 1, draw 0.5,
-- loss 0. Both expectations use pre-match ratings; deltas apply afterwards.
-- Rows come out in match order, team 1 then team 2, in roster order.
create or replace function private.compute_group_rating_events(p_matches private.replay_match[])
returns table (
  match_id uuid,
  player_id uuid,
  sequence integer,
  team smallint,
  result text,
  actual numeric,
  played_at timestamptz,
  team_rating double precision,
  opponent_rating double precision,
  expected double precision,
  k smallint,
  provisional boolean,
  match_number integer,
  rating_before double precision,
  rating_after double precision
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  -- Per player seen so far: rating (full precision) and eligible matches.
  -- Parallel arrays, not jsonb: jsonb would round-trip ratings through text.
  v_known uuid[] := '{}';
  v_known_ratings double precision[] := '{}';
  v_known_counts integer[] := '{}';
  v_slot integer;
  v_match private.replay_match;
  v_players uuid[];
  v_sequence integer := 0;
  v_ratings double precision[];
  v_counts integer[];
  v_mean double precision[];
  v_index integer;
  v_team smallint;
  v_own double precision;
  v_opponents double precision;
  v_expected double precision;
  v_actual numeric;
  v_k smallint;
  v_after double precision[];
begin
  foreach v_match in array p_matches loop
    v_players := v_match.team1 || v_match.team2;
    v_ratings := array[]::double precision[];
    v_counts := array[]::integer[];
    for v_index in 1..4 loop
      v_slot := pg_catalog.array_position(v_known, v_players[v_index]);
      v_ratings := v_ratings || coalesce(v_known_ratings[v_slot], 1500);
      v_counts := v_counts || coalesce(v_known_counts[v_slot], 0);
    end loop;
    v_mean := array[(v_ratings[1] + v_ratings[2]) / 2, (v_ratings[3] + v_ratings[4]) / 2];
    v_after := array[]::double precision[];

    for v_index in 1..4 loop
      v_team := case when v_index <= 2 then 1 else 2 end;
      v_own := v_mean[v_team];
      v_opponents := v_mean[3 - v_team];
      v_expected := 1 / (1 + pg_catalog.power(10::double precision, (v_opponents - v_own) / 400));
      v_actual := case
        when v_match.team1_sets = v_match.team2_sets then 0.5
        when (v_match.team1_sets > v_match.team2_sets) = (v_team = 1) then 1
        else 0
      end;
      v_k := case when v_counts[v_index] < 10 then 64 else 32 end;
      v_after := v_after || (v_ratings[v_index] + v_k * (v_actual::double precision - v_expected));

      match_id := v_match.id;
      player_id := v_players[v_index];
      sequence := v_sequence;
      team := v_team;
      result := case v_actual when 1 then 'win' when 0.5 then 'draw' else 'loss' end;
      actual := v_actual;
      played_at := v_match.played_at;
      team_rating := v_own;
      opponent_rating := v_opponents;
      expected := v_expected;
      k := v_k;
      provisional := v_counts[v_index] < 10;
      match_number := v_counts[v_index] + 1;
      rating_before := v_ratings[v_index];
      rating_after := v_after[v_index];
      return next;
    end loop;

    for v_index in 1..4 loop
      v_slot := pg_catalog.array_position(v_known, v_players[v_index]);
      if v_slot is null then
        v_known := v_known || v_players[v_index];
        v_slot := pg_catalog.cardinality(v_known);
      end if;
      v_known_ratings[v_slot] := v_after[v_index];
      v_known_counts[v_slot] := v_counts[v_index] + 1;
    end loop;
    v_sequence := v_sequence + 1;
  end loop;
end;
$$;

revoke all on function private.compute_group_rating_events(private.replay_match[]) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Season standings (computeSeasons)
-- ------------------------------------------------------------
-- Each quarter starts at zero. Points per the quarter's season rule version
-- (v1: win 3, draw 2, loss 1), uncapped. Rank by points, then wins, then
-- total game difference; an exact tie shares the rank (1, 1, 3). A quarter
-- without a group_seasons row (a match dated in the future) uses the latest
-- rules, as a new season would.
create or replace function private.compute_group_season_standings(p_group_id uuid, p_matches private.replay_match[])
returns table (
  year smallint,
  quarter smallint,
  player_id uuid,
  rank integer,
  matches integer,
  wins integer,
  draws integer,
  losses integer,
  points integer,
  games_for integer,
  games_against integer,
  rule_version smallint
)
language sql
stable
set search_path = ''
as $$
  with entries as (
    select
      m.quarter_start,
      p.player_id,
      case
        when m.team1_sets = m.team2_sets then 'draw'
        when (m.team1_sets > m.team2_sets) = (p.team = 1) then 'win'
        else 'loss'
      end as outcome,
      case when p.team = 1 then m.team1_games else m.team2_games end as games_for,
      case when p.team = 1 then m.team2_games else m.team1_games end as games_against
    from pg_catalog.unnest(p_matches) as m
    cross join lateral (
      select t.player_id, 1 as team from pg_catalog.unnest(m.team1) as t(player_id)
      union all
      select t.player_id, 2 as team from pg_catalog.unnest(m.team2) as t(player_id)
    ) as p
  ),
  rules as (
    select q.quarter_start, r.version, r.win_points, r.draw_points, r.loss_points
    from (select distinct e.quarter_start from entries as e) as q
    cross join lateral (
      select coalesce(
        (select s.rule_version from public.group_seasons as s
         where s.group_id = p_group_id and s.starts_on = q.quarter_start),
        (select max(v.version) from public.season_rule_versions as v)
      ) as version
    ) as chosen
    join public.season_rule_versions as r on r.version = chosen.version
  ),
  tallies as (
    select
      e.quarter_start,
      e.player_id,
      r.version,
      count(*)::integer as matches,
      count(*) filter (where e.outcome = 'win')::integer as wins,
      count(*) filter (where e.outcome = 'draw')::integer as draws,
      count(*) filter (where e.outcome = 'loss')::integer as losses,
      sum(case e.outcome when 'win' then r.win_points when 'draw' then r.draw_points else r.loss_points end)::integer as points,
      sum(e.games_for)::integer as games_for,
      sum(e.games_against)::integer as games_against
    from entries as e
    join rules as r on r.quarter_start = e.quarter_start
    group by e.quarter_start, e.player_id, r.version
  )
  select
    extract(year from t.quarter_start)::smallint,
    extract(quarter from t.quarter_start)::smallint,
    t.player_id,
    (rank() over (
      partition by t.quarter_start
      order by t.points desc, t.wins desc, t.games_for - t.games_against desc
    ))::integer,
    t.matches, t.wins, t.draws, t.losses, t.points, t.games_for, t.games_against,
    t.version
  from tallies as t;
$$;

revoke all on function private.compute_group_season_standings(uuid, private.replay_match[]) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Projection tables
-- ------------------------------------------------------------
-- Bump when the replay's rules or output change; every stored row records the
-- version that produced it, and a refresh rewrites the group at the current
-- version. Version 1: Elo K 64/32 with 10 calibration matches, 1500 start;
-- season points from season_rule_versions.
create or replace function private.competition_projection_version()
returns smallint
language sql
immutable
set search_path = ''
as $$ select 1::smallint; $$;

revoke all on function private.competition_projection_version() from public, anon, authenticated;

create table if not exists public.group_rating_events (
  group_id uuid not null references public.groups (id) on delete cascade,
  match_id uuid not null references public.matches (id) on delete cascade,
  -- No foreign key: sporting results outlive player rows (MAR-257).
  player_id uuid not null,
  -- 0-based position of the match in the group's eligible history.
  sequence integer not null check (sequence >= 0),
  team smallint not null check (team in (1, 2)),
  result text not null check (result in ('win', 'draw', 'loss')),
  actual numeric(2, 1) not null check (actual in (0, 0.5, 1)),
  played_at timestamptz not null,
  -- Pre-match means of the player's team and the opponents, full precision.
  team_rating double precision not null,
  opponent_rating double precision not null,
  expected double precision not null check (expected > 0 and expected < 1),
  k smallint not null,
  -- Fewer than 10 eligible matches before this one ("Nivel en calibración").
  provisional boolean not null,
  -- 1-based count of the player's eligible matches, this one included.
  match_number integer not null check (match_number >= 1),
  rating_before double precision not null,
  rating_after double precision not null,
  projection_version smallint not null,
  primary key (group_id, match_id, player_id),
  constraint group_rating_events_sequence_unique unique (group_id, sequence, player_id)
);

create index if not exists group_rating_events_player
  on public.group_rating_events (group_id, player_id, sequence);
create index if not exists group_rating_events_match
  on public.group_rating_events (match_id);

create table if not exists public.group_season_standings (
  group_id uuid not null references public.groups (id) on delete cascade,
  year smallint not null check (year between 2000 and 9999),
  quarter smallint not null check (quarter between 1 and 4),
  player_id uuid not null,
  -- 1-based; an exact tie on points, wins and game difference shares it.
  rank integer not null check (rank >= 1),
  matches integer not null check (matches >= 1),
  wins integer not null check (wins >= 0),
  draws integer not null check (draws >= 0),
  losses integer not null check (losses >= 0),
  points integer not null check (points >= 0),
  games_for integer not null,
  games_against integer not null,
  rule_version smallint not null references public.season_rule_versions (version),
  projection_version smallint not null,
  primary key (group_id, year, quarter, player_id),
  constraint group_season_standings_outcomes check (wins + draws + losses = matches)
);

create table if not exists public.group_projections (
  group_id uuid primary key references public.groups (id) on delete cascade,
  projection_version smallint not null,
  -- The group's timezone the quarters were computed in.
  timezone text not null,
  eligible_matches integer not null,
  rating_events integer not null,
  standings integer not null,
  -- When a refresh last changed this row; an identical replay keeps it.
  refreshed_at timestamptz not null
);

comment on table public.group_rating_events is
  'Doubles Elo change per player per eligible match, replayed server-side (MAR-253). Written only by refresh_group_projections.';
comment on table public.group_season_standings is
  'Quarterly season table per player, replayed server-side (MAR-253). Written only by refresh_group_projections.';
comment on table public.group_projections is
  'Per group: projection version and what the last replay wrote (MAR-253).';

-- Members read their group's projections; nobody but the database writes them.
alter table public.group_rating_events enable row level security;
alter table public.group_season_standings enable row level security;
alter table public.group_projections enable row level security;
-- service_role too: writes go through refresh_group_projections and its lock.
revoke all on table public.group_rating_events from public, anon, authenticated, service_role;
revoke all on table public.group_season_standings from public, anon, authenticated, service_role;
revoke all on table public.group_projections from public, anon, authenticated, service_role;
grant select on table public.group_rating_events to service_role;
grant select on table public.group_season_standings to service_role;
grant select on table public.group_projections to service_role;
grant select on table public.group_rating_events to authenticated;
grant select on table public.group_season_standings to authenticated;
grant select on table public.group_projections to authenticated;

drop policy if exists "Rating events viewable by group members" on public.group_rating_events;
create policy "Rating events viewable by group members"
  on public.group_rating_events for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

drop policy if exists "Season standings viewable by group members" on public.group_season_standings;
create policy "Season standings viewable by group members"
  on public.group_season_standings for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

drop policy if exists "Projections viewable by group members" on public.group_projections;
create policy "Projections viewable by group members"
  on public.group_projections for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

-- ------------------------------------------------------------
-- Refresh and reconcile (service role only)
-- ------------------------------------------------------------
-- Replays one group and replaces its projection rows. A per-group advisory
-- lock serialises concurrent refreshes, and the result depends only on the
-- group's matches, so retries and races converge on the same rows: nothing is
-- ever counted twice. Returns what it wrote.
create or replace function public.refresh_group_projections(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text;
  v_version smallint := private.competition_projection_version();
  v_matches private.replay_match[];
  v_events integer;
  v_standings integer;
  v_now timestamptz := pg_catalog.now();
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('group_projections:' || p_group_id::text, 0)
  );

  -- Quarters must exist with their rule versions before standings use them.
  perform private.sync_group_seasons(p_group_id, v_now);

  select g.timezone into v_timezone from public.groups as g where g.id = p_group_id;
  if not found then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;

  v_matches := private.group_replay_matches(p_group_id);

  delete from public.group_rating_events where group_id = p_group_id;
  insert into public.group_rating_events (
    group_id, match_id, player_id, sequence, team, result, actual, played_at,
    team_rating, opponent_rating, expected, k, provisional, match_number,
    rating_before, rating_after, projection_version
  )
  select p_group_id, e.match_id, e.player_id, e.sequence, e.team, e.result, e.actual, e.played_at,
    e.team_rating, e.opponent_rating, e.expected, e.k, e.provisional, e.match_number,
    e.rating_before, e.rating_after, v_version
  from private.compute_group_rating_events(v_matches) as e;
  get diagnostics v_events = row_count;

  delete from public.group_season_standings where group_id = p_group_id;
  insert into public.group_season_standings (
    group_id, year, quarter, player_id, rank, matches, wins, draws, losses,
    points, games_for, games_against, rule_version, projection_version
  )
  select p_group_id, s.year, s.quarter, s.player_id, s.rank, s.matches, s.wins, s.draws, s.losses,
    s.points, s.games_for, s.games_against, s.rule_version, v_version
  from private.compute_group_season_standings(p_group_id, v_matches) as s;
  get diagnostics v_standings = row_count;

  insert into public.group_projections as p (
    group_id, projection_version, timezone, eligible_matches, rating_events, standings, refreshed_at
  )
  values (p_group_id, v_version, v_timezone, pg_catalog.cardinality(v_matches), v_events, v_standings, v_now)
  on conflict (group_id) do update
  set projection_version = excluded.projection_version,
      timezone = excluded.timezone,
      eligible_matches = excluded.eligible_matches,
      rating_events = excluded.rating_events,
      standings = excluded.standings,
      refreshed_at = excluded.refreshed_at
  -- A replay that changes nothing leaves the row (and refreshed_at) as it was.
  where (p.projection_version, p.timezone, p.eligible_matches, p.rating_events, p.standings)
    is distinct from (
      excluded.projection_version, excluded.timezone, excluded.eligible_matches,
      excluded.rating_events, excluded.standings
    );

  return pg_catalog.jsonb_build_object(
    'groupId', p_group_id,
    'projectionVersion', v_version,
    'eligibleMatches', pg_catalog.cardinality(v_matches),
    'ratingEvents', v_events,
    'standings', v_standings
  );
end;
$$;

revoke all on function public.refresh_group_projections(uuid) from public, anon, authenticated;
grant execute on function public.refresh_group_projections(uuid) to service_role;

-- Compares the stored projection with a fresh replay of the group's current
-- matches, writing nothing. `missing`: rows a refresh would add; `unexpected`:
-- stored rows a refresh would remove (a changed row counts in both). In sync
-- when both are zero everywhere and the stored version is current. Run it
-- before a refresh as a preview, and after one as a check.
create or replace function public.reconcile_group_projections(p_group_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_version smallint := private.competition_projection_version();
  v_matches private.replay_match[];
  v_stored_version smallint;
  v_events jsonb;
  v_standings jsonb;
begin
  if not exists (select 1 from public.groups as g where g.id = p_group_id) then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;

  v_matches := private.group_replay_matches(p_group_id);
  select p.projection_version into v_stored_version from public.group_projections as p where p.group_id = p_group_id;

  with fresh as (
    select e.match_id, e.player_id, e.sequence, e.team, e.result, e.actual, e.played_at,
      e.team_rating, e.opponent_rating, e.expected, e.k, e.provisional, e.match_number,
      e.rating_before, e.rating_after, v_version as projection_version
    from private.compute_group_rating_events(v_matches) as e
  ),
  stored as (
    select r.match_id, r.player_id, r.sequence, r.team, r.result, r.actual, r.played_at,
      r.team_rating, r.opponent_rating, r.expected, r.k, r.provisional, r.match_number,
      r.rating_before, r.rating_after, r.projection_version
    from public.group_rating_events as r
    where r.group_id = p_group_id
  )
  select pg_catalog.jsonb_build_object(
    'stored', (select count(*) from stored),
    'fresh', (select count(*) from fresh),
    'missing', (select count(*) from (select * from fresh except all select * from stored) as x),
    'unexpected', (select count(*) from (select * from stored except all select * from fresh) as x)
  )
  into v_events;

  with fresh as (
    select s.year, s.quarter, s.player_id, s.rank, s.matches, s.wins, s.draws, s.losses,
      s.points, s.games_for, s.games_against, s.rule_version, v_version as projection_version
    from private.compute_group_season_standings(p_group_id, v_matches) as s
  ),
  stored as (
    select s.year, s.quarter, s.player_id, s.rank, s.matches, s.wins, s.draws, s.losses,
      s.points, s.games_for, s.games_against, s.rule_version, s.projection_version
    from public.group_season_standings as s
    where s.group_id = p_group_id
  )
  select pg_catalog.jsonb_build_object(
    'stored', (select count(*) from stored),
    'fresh', (select count(*) from fresh),
    'missing', (select count(*) from (select * from fresh except all select * from stored) as x),
    'unexpected', (select count(*) from (select * from stored except all select * from fresh) as x)
  )
  into v_standings;

  return pg_catalog.jsonb_build_object(
    'groupId', p_group_id,
    'projectionVersion', v_version,
    'storedVersion', v_stored_version,
    'eligibleMatches', pg_catalog.cardinality(v_matches),
    'ratingEvents', v_events,
    'standings', v_standings,
    'inSync', v_stored_version is not distinct from v_version
      and (v_events ->> 'missing')::integer = 0 and (v_events ->> 'unexpected')::integer = 0
      and (v_standings ->> 'missing')::integer = 0 and (v_standings ->> 'unexpected')::integer = 0
  );
end;
$$;

revoke all on function public.reconcile_group_projections(uuid) from public, anon, authenticated;
grant execute on function public.reconcile_group_projections(uuid) to service_role;

-- ------------------------------------------------------------
-- Backfill: every group's full history, no date cutoff, no match cap.
-- ------------------------------------------------------------
do $$
begin
  perform public.refresh_group_projections(g.id) from public.groups as g order by g.id;
end;
$$;
