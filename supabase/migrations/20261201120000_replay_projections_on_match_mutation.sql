-- ============================================================
-- Replay competition projections on every match mutation (MAR-254,
-- slice 2 of MAR-237)
-- ============================================================
-- Slice 1 (20261130200000_group_competition_projections.sql) stores each
-- group's Elo rating events and season standings, rebuilt only by
-- refresh_group_projections. This keeps them current from the database
-- itself, so every client (web, native, Watch, MCP) is covered by writing to
-- public.matches:
--
--   * Statement triggers on public.matches (insert, update, delete) find the
--     changed eligible matches and replay each touched group from its
--     earliest affected match: the earlier of a match's old and new position,
--     so a match moved to another quarter updates both seasons. Rating events
--     before that match are kept; the quarters of the old and new positions
--     are recomputed. Edits that cannot change the replay (live scoring, a
--     court number, finished_at on an already finished match) write nothing.
--   * A group timezone change replays the whole group.
--   * The replay takes the same per-group lock as refresh_group_projections,
--     so concurrent mutations and retries converge without double counting.
--     It runs in the mutating transaction: a rollback undoes it too.
--   * If the stored projection is missing, from an older projection version
--     or timezone, or its kept history does not line up with the matches, the
--     group is replayed in full instead.
--   * Seasons are not synced here: they roll over on read, as before.
--
-- Operations and rollback: plans/competition-projections.md.
-- Safe to re-run: every step is guarded or idempotent.
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- No foreign key from rating events to matches
-- ------------------------------------------------------------
-- Inserting a rating event made the foreign key check take a key-share lock
-- on its match. A transaction deleting that match holds the row lock and
-- waits for the group lock this replay holds: a deadlock. The replay already
-- removes a deleted match's rows (its old position is where the replay
-- starts), and reconcile reports any row left behind, so the key is dropped.
alter table public.group_rating_events drop constraint if exists group_rating_events_match_id_fkey;

comment on column public.group_rating_events.match_id is
  'The match (no foreign key: a match delete must not lock against the replay; the replay removes its rows).';

-- ------------------------------------------------------------
-- Replay input: the recording time, to find where a replay starts
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_attribute as a
    join pg_catalog.pg_type as t on t.typrelid = a.attrelid
    join pg_catalog.pg_namespace as n on n.oid = t.typnamespace
    where n.nspname = 'private' and t.typname = 'replay_match'
      and a.attname = 'created_at' and not a.attisdropped
  ) then
    alter type private.replay_match add attribute created_at timestamptz;
  end if;
end;
$$;

-- As in slice 1, plus created_at: the replay order is date, created_at, id.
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
        tally.team1_sets, tally.team2_sets, tally.team1_games, tally.team2_games, m.created_at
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
-- Elo replay that can resume part-way through a history
-- ------------------------------------------------------------
-- Same rules as slice 1. With no seed it replays from the start, exactly as
-- before. A resumed replay passes the position of its first match and, per
-- player seen so far, the rating after their latest earlier match and how
-- many eligible matches they had played (parallel arrays).
drop function if exists private.compute_group_rating_events(private.replay_match[]);

create or replace function private.compute_group_rating_events(
  p_matches private.replay_match[],
  p_first_sequence integer default 0,
  p_seed_players uuid[] default '{}',
  p_seed_ratings double precision[] default '{}',
  p_seed_counts integer[] default '{}'
)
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
  v_known uuid[] := p_seed_players;
  v_known_ratings double precision[] := p_seed_ratings;
  v_known_counts integer[] := p_seed_counts;
  v_slot integer;
  v_match private.replay_match;
  v_players uuid[];
  v_sequence integer := p_first_sequence;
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

revoke all on function private.compute_group_rating_events(private.replay_match[], integer, uuid[], double precision[], integer[])
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Replay on change
-- ------------------------------------------------------------
-- Replays one group from its earliest affected match: the first eligible
-- match at or after (p_from_date, p_from_created_at, p_from_id) in replay
-- order. Rating events before it are kept and seed the replay; the season
-- quarters containing p_dates (the old and new dates of every changed match)
-- are recomputed.
--
-- Without a starting point, or when the stored projection cannot be resumed
-- (missing, older projection version or timezone, kept history that does not
-- line up with the matches), it replays the whole group. Unlike
-- refresh_group_projections (below) it does not sync seasons:
-- seasons roll over on read (get_group_seasons), and a quarter without a
-- season row already uses the latest rules, as its season would.
--
-- A group that no longer exists (being deleted) is skipped.
create or replace function private.replay_group_projections(
  p_group_id uuid,
  p_from_date timestamptz default null,
  p_from_created_at timestamptz default null,
  p_from_id uuid default null,
  p_dates timestamptz[] default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version smallint := private.competition_projection_version();
  v_now timestamptz := pg_catalog.now();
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
  delete from public.group_season_standings as s
  where s.group_id = p_group_id
    and (v_full or pg_catalog.make_date(s.year, (s.quarter - 1) * 3 + 1, 1) = any (v_quarters));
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

revoke all on function private.replay_group_projections(uuid, timestamptz, timestamptz, uuid, timestamptz[])
  from public, anon, authenticated;

-- A refresh is now a season sync followed by a full replay: one replay code
-- path for the triggers and the operators. Same signature, grants and result.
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
  perform private.sync_group_seasons(p_group_id, pg_catalog.now());
  perform private.replay_group_projections(p_group_id);

  select p.* into v_stored from public.group_projections as p where p.group_id = p_group_id;
  return pg_catalog.jsonb_build_object(
    'groupId', p_group_id,
    'projectionVersion', v_stored.projection_version,
    'eligibleMatches', v_stored.eligible_matches,
    'ratingEvents', v_stored.rating_events,
    'standings', v_stored.standings
  );
end;
$$;

revoke all on function public.refresh_group_projections(uuid) from public, anon, authenticated;
grant execute on function public.refresh_group_projections(uuid) to service_role;

-- ------------------------------------------------------------
-- Match triggers
-- ------------------------------------------------------------
-- One function for the three statement triggers. A match matters to the
-- replay only while it is eligible, and then only through its group, played
-- date, recording time, teams and sets. Rows whose replay-relevant values are
-- the same before and after cancel out; each remaining row contributes its
-- old or new position. Groups are replayed in id order, so two statements
-- touching the same groups take their locks in the same order.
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
      pg_catalog.array_agg(c.date) as dates
    from changed as c
    group by c.group_id
    order by c.group_id
  loop
    perform private.replay_group_projections(
      v_group.group_id, v_group.from_date, v_group.from_created_at, v_group.from_id, v_group.dates
    );
  end loop;

  return null;
end;
$$;

revoke all on function private.replay_projections_after_match_change() from public, anon, authenticated;

drop trigger if exists matches_replay_projections_insert on public.matches;
create trigger matches_replay_projections_insert
  after insert on public.matches
  referencing new table as new_rows
  for each statement execute function private.replay_projections_after_match_change();

drop trigger if exists matches_replay_projections_update on public.matches;
create trigger matches_replay_projections_update
  after update on public.matches
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.replay_projections_after_match_change();

drop trigger if exists matches_replay_projections_delete on public.matches;
create trigger matches_replay_projections_delete
  after delete on public.matches
  referencing old table as old_rows
  for each statement execute function private.replay_projections_after_match_change();

-- ------------------------------------------------------------
-- Group timezone: quarters move, so replay the whole group
-- ------------------------------------------------------------
create or replace function private.replay_projections_after_timezone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.replay_group_projections(new.id);
  return null;
end;
$$;

revoke all on function private.replay_projections_after_timezone_change() from public, anon, authenticated;

drop trigger if exists groups_replay_projections_timezone on public.groups;
create trigger groups_replay_projections_timezone
  after update of timezone on public.groups
  for each row
  when (old.timezone is distinct from new.timezone)
  execute function private.replay_projections_after_timezone_change();

-- ------------------------------------------------------------
-- Catch up: matches may have changed since slice 1's backfill.
-- ------------------------------------------------------------
do $$
begin
  perform public.refresh_group_projections(g.id) from public.groups as g order by g.id;
end;
$$;
