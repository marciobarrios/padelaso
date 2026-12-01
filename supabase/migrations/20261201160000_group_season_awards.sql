-- ============================================================
-- Seasonal awards in the competition projection (MAR-239)
-- ============================================================
-- Rules: plans/seasons-elo-awards.md ("Seasonal awards"), thresholds approved
-- 1 December 2026. Mirrors computeSeasonAwards in
-- packages/domain/src/season-awards.ts.
--
--   * public.group_season_awards: one row per player per award per quarter
--     (per week for unbeaten_week), with the evidence. Shared awards are one
--     row per holder; a vacant award has no row. A unique key makes a second
--     grant of the same award impossible. granted_at is when the player first
--     got it; it survives replays that keep it.
--   * private.compute_group_season_awards: the awards of a group's quarters,
--     from the stored standings and rating events (pre-match expectations)
--     and the replayed matches. Awards never change points, ranks or Elo.
--   * private.replay_group_projections recomputes the awards of every quarter
--     the replay touched: the changed quarters, and every quarter from the
--     first replayed match on, since a correction moves later Elo. For an
--     ended quarter whose standings or award holders changed, the correction
--     record (group_season_corrections, MAR-255) now also holds the old and
--     new awards. A change to the evidence alone (a later Elo move nudging a
--     gain) updates the award without a record. The first award computation
--     of a group is not a correction.
--   * group_projections.awards: rows written; null until awards are first
--     computed, which the backfill below does for every group.
--   * reconcile_group_projections also compares the awards.
--
-- Operations and rollback: plans/competition-projections.md.
-- Safe to re-run: every step is guarded or idempotent. It writes no match,
-- player or group data, no standings or rating changes, and no corrections.
-- ------------------------------------------------------------

create table if not exists public.group_season_awards (
  group_id uuid not null references public.groups (id) on delete cascade,
  year smallint not null check (year between 2000 and 9999),
  quarter smallint not null check (quarter between 1 and 4),
  award text not null check (award in (
    'champion', 'podium', 'most_improved', 'best_win_rate', 'on_fire',
    'giant_killer', 'dream_team', 'unbeaten_week', 'most_matches'
  )),
  -- No foreign key: sporting results outlive player rows (MAR-257).
  player_id uuid not null,
  -- Monday of the local week for unbeaten_week; null for season awards.
  week_start date,
  -- Why the player holds it; keys as in SeasonAwardEvidence (season-awards.ts).
  evidence jsonb not null check (pg_catalog.jsonb_typeof(evidence) = 'object'),
  -- When the player first held it; a replay that keeps the award keeps this.
  granted_at timestamptz not null default pg_catalog.now(),
  projection_version smallint not null,
  constraint group_season_awards_week check ((award = 'unbeaten_week') = (week_start is not null)),
  -- One grant per award, holder, quarter and week: no duplicates.
  constraint group_season_awards_unique unique nulls not distinct (group_id, year, quarter, award, player_id, week_start)
);

comment on table public.group_season_awards is
  'Seasonal awards per holder per quarter, replayed server-side (MAR-239). Written only by the projection replay.';

alter table public.group_season_awards enable row level security;
revoke all on table public.group_season_awards from public, anon, authenticated, service_role;
grant select on table public.group_season_awards to service_role;
grant select on table public.group_season_awards to authenticated;

drop policy if exists "Season awards viewable by group members" on public.group_season_awards;
create policy "Season awards viewable by group members"
  on public.group_season_awards for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

alter table public.group_projections add column if not exists awards integer;
comment on column public.group_projections.awards is
  'Award rows the last replay left; null until the group''s awards were first computed (MAR-239).';

alter table public.group_season_corrections add column if not exists old_awards jsonb;
alter table public.group_season_corrections add column if not exists new_awards jsonb;
comment on column public.group_season_corrections.old_awards is
  'The quarter''s awards before the correction: [{award, playerId, weekStart, evidence}]. Null on records before MAR-239 or before the group''s awards existed.';
comment on column public.group_season_corrections.new_awards is
  'The quarter''s awards after the correction. Null on records before MAR-239.';

-- ------------------------------------------------------------
-- Awards (computeSeasonAwards)
-- ------------------------------------------------------------
-- For the quarters in p_quarters (first local days; null: every quarter),
-- from p_matches (the group's eligible matches in replay order) and the
-- group's stored standings and rating events, which must be current.
-- Ratings and expectations are compared as displayed (roundRating): ratings
-- to 1 decimal, expectations to 4.
create or replace function private.compute_group_season_awards(
  p_group_id uuid,
  p_matches private.replay_match[],
  p_quarters date[] default null
)
returns table (year smallint, quarter smallint, award text, player_id uuid, week_start date, evidence jsonb)
language sql
stable
set search_path = ''
as $$
  with grp as (
    select g.timezone from public.groups as g where g.id = p_group_id
  ),
  deleted as (
    select d.id, private.season_quarter_start(d.deleted_at, grp.timezone) as from_quarter
    from public.players as d
    cross join grp
    where d.group_id = p_group_id and d.deleted_at is not null
  ),
  scoped as (
    select m.*, m.ordinality as ord
    from pg_catalog.unnest(p_matches) with ordinality as m
    where p_quarters is null or m.quarter_start = any (p_quarters)
  ),
  -- Each scoped match's rating events, read once. A match counts for Giant
  -- Killer only when none of its four players was calibrating.
  events as (
    select r.match_id, r.player_id, r.result, r.expected, r.team_rating, r.opponent_rating,
      r.rating_before, r.rating_after,
      pg_catalog.bool_or(r.provisional) over (partition by r.match_id) as any_provisional
    from public.group_rating_events as r
    where r.group_id = p_group_id and r.match_id in (select s.id from scoped as s)
  ),
  -- One row per counted player per match: deleted players drop out from
  -- their deletion quarter on, as in the standings.
  entries as (
    select
      m.quarter_start, m.ord, m.id as match_id, p.player_id, p.team,
      pg_catalog.date_trunc('week', m.played_at at time zone grp.timezone)::date as week_start,
      case
        when m.team1_sets = m.team2_sets then 'draw'
        when (m.team1_sets > m.team2_sets) = (p.team = 1) then 'win'
        else 'loss'
      end as outcome,
      case when p.team = 1 then m.team1_games - m.team2_games else m.team2_games - m.team1_games end as game_difference,
      e.rating_before, e.rating_after, e.expected, e.team_rating, e.opponent_rating, e.any_provisional
    from scoped as m
    cross join grp
    cross join lateral (
      select t.player_id, 1 as team from pg_catalog.unnest(m.team1) as t(player_id)
      union all
      select t.player_id, 2 as team from pg_catalog.unnest(m.team2) as t(player_id)
    ) as p
    join events as e on e.match_id = m.id and e.player_id = p.player_id
    where not exists (
      select 1 from deleted as d where d.id = p.player_id and m.quarter_start >= d.from_quarter
    )
  ),
  standings as (
    select private.quarter_first_day(s.year, s.quarter) as quarter_start, s.player_id, s.rank, s.points,
      s.matches, s.wins,
      pg_catalog.max(s.matches) over (partition by s.year, s.quarter) as most
    from public.group_season_standings as s
    where s.group_id = p_group_id
      and (p_quarters is null or private.quarter_first_day(s.year, s.quarter) = any (p_quarters))
  ),
  -- Champion and podium: ranks 1 to 3 with 6 matches; a place below it is vacant.
  podium as (
    select s.quarter_start, a.award, s.player_id, null::date as week_start,
      pg_catalog.jsonb_build_object('rank', s.rank, 'points', s.points, 'matches', s.matches) as evidence
    from standings as s
    cross join lateral (values ('champion'), ('podium')) as a(award)
    where s.matches >= 6 and s.rank <= 3 and (a.award = 'podium' or s.rank = 1)
  ),
  most_matches as (
    select s.quarter_start, 'most_matches', s.player_id, null::date,
      pg_catalog.jsonb_build_object('matches', s.matches)
    from standings as s
    where s.matches = s.most
  ),
  -- Win rates rank exactly as fractions: equal wins/matches share rank 1.
  best_win_rate as (
    select r.quarter_start, 'best_win_rate', r.player_id, null::date,
      pg_catalog.jsonb_build_object('wins', r.wins, 'matches', r.matches)
    from (
      select s.*, pg_catalog.rank() over (
        partition by s.quarter_start order by s.wins::numeric / s.matches desc
      ) as place
      from standings as s
      where s.matches >= 15 and s.wins > 0
    ) as r
    where r.place = 1
  ),
  -- Most improved: last rating after minus first rating before, as displayed.
  climbs as (
    select c.*, c.rating_after - c.rating_before as gain,
      pg_catalog.max(c.rating_after - c.rating_before) over (partition by c.quarter_start) as best
    from (
      select e.quarter_start, e.player_id, count(*) as matches,
        pg_catalog.round(((pg_catalog.array_agg(e.rating_before order by e.ord))[1])::numeric, 1) as rating_before,
        pg_catalog.round(((pg_catalog.array_agg(e.rating_after order by e.ord desc))[1])::numeric, 1) as rating_after
      from entries as e
      group by e.quarter_start, e.player_id
      having count(*) >= 10
    ) as c
  ),
  most_improved as (
    select c.quarter_start, 'most_improved', c.player_id, null::date,
      pg_catalog.jsonb_build_object(
        'gain', c.gain, 'ratingBefore', c.rating_before, 'ratingAfter', c.rating_after, 'matches', c.matches
      )
    from climbs as c
    where c.gain > 0 and c.gain = c.best
  ),
  -- On fire: runs of consecutive wins (gaps and islands); the earliest of a
  -- player's longest runs is the evidence.
  islands as (
    select e.quarter_start, e.player_id, e.match_id, e.ord, e.outcome,
      pg_catalog.row_number() over (partition by e.quarter_start, e.player_id order by e.ord)
        - pg_catalog.row_number() over (partition by e.quarter_start, e.player_id, e.outcome order by e.ord) as island
    from entries as e
  ),
  streaks as (
    select s.*, pg_catalog.max(s.streak) over (partition by s.quarter_start) as best
    from (
      select distinct on (i.quarter_start, i.player_id)
        i.quarter_start, i.player_id, count(*) as streak,
        (pg_catalog.array_agg(i.match_id order by i.ord))[1] as from_match,
        (pg_catalog.array_agg(i.match_id order by i.ord desc))[1] as to_match
      from islands as i
      where i.outcome = 'win'
      group by i.quarter_start, i.player_id, i.island
      order by i.quarter_start, i.player_id, count(*) desc, min(i.ord)
    ) as s
  ),
  on_fire as (
    select s.quarter_start, 'on_fire', s.player_id, null::date,
      pg_catalog.jsonb_build_object('streak', s.streak, 'fromMatchId', s.from_match, 'toMatchId', s.to_match)
    from streaks as s
    where s.streak >= 4 and s.streak = s.best
  ),
  -- Giant killer: wins at 0.35 or less, every player calibrated; the counted
  -- winners of the lowest expectation hold it, each once (earliest match).
  upsets as (
    select u.*, pg_catalog.min(u.rounded) over (partition by u.quarter_start) as lowest
    from (
      select e.quarter_start, e.ord, e.match_id, e.player_id,
        pg_catalog.round(e.expected::numeric, 4) as rounded,
        pg_catalog.round(e.team_rating::numeric, 1) as team_rating,
        pg_catalog.round(e.opponent_rating::numeric, 1) as opponent_rating
      from entries as e
      where e.outcome = 'win' and not e.any_provisional
        and pg_catalog.round(e.expected::numeric, 4) <= 0.35
    ) as u
  ),
  giant_killer as (
    select distinct on (u.quarter_start, u.player_id)
      u.quarter_start, 'giant_killer', u.player_id, null::date,
      pg_catalog.jsonb_build_object(
        'matchId', u.match_id, 'expected', u.rounded,
        'teamRating', u.team_rating, 'opponentRating', u.opponent_rating
      )
    from upsets as u
    where u.rounded = u.lowest
    order by u.quarter_start, u.player_id, u.ord
  ),
  -- Dream team: teammates with 5 matches together, both still counted; best
  -- win rate together, then wins, then game difference.
  pairs as (
    select p.*, pg_catalog.rank() over (
      partition by p.quarter_start
      order by p.wins::numeric / p.matches desc, p.wins desc, p.game_difference desc
    ) as place
    from (
      select a.quarter_start, a.player_id as first_id, b.player_id as second_id,
        count(*) as matches,
        count(*) filter (where a.outcome = 'win') as wins,
        count(*) filter (where a.outcome = 'draw') as draws,
        count(*) filter (where a.outcome = 'loss') as losses,
        sum(a.game_difference) as game_difference
      from entries as a
      join entries as b on b.match_id = a.match_id and b.team = a.team and b.player_id > a.player_id
      group by a.quarter_start, a.player_id, b.player_id
      having count(*) >= 5 and count(*) filter (where a.outcome = 'win') > 0
    ) as p
  ),
  -- One grant per player: in two tied best pairs, they hold it once, with
  -- both partners.
  dream_team as (
    select p.quarter_start, 'dream_team', h.player_id, null::date,
      pg_catalog.jsonb_build_object('partners', pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'partnerId', h.partner_id, 'matches', p.matches, 'wins', p.wins, 'draws', p.draws,
          'losses', p.losses, 'gameDifference', p.game_difference
        ) order by h.partner_id
      ))
    from pairs as p
    cross join lateral (values (p.first_id, p.second_id), (p.second_id, p.first_id)) as h(player_id, partner_id)
    where p.place = 1
    group by p.quarter_start, h.player_id
  ),
  unbeaten_week as (
    select e.quarter_start, 'unbeaten_week', e.player_id, e.week_start,
      pg_catalog.jsonb_build_object('matches', count(*))
    from entries as e
    group by e.quarter_start, e.player_id, e.week_start
    having count(*) >= 3 and bool_and(e.outcome = 'win')
  ),
  awards as (
    select * from podium
    union all select * from most_matches
    union all select * from best_win_rate
    union all select * from most_improved
    union all select * from on_fire
    union all select * from giant_killer
    union all select * from dream_team
    union all select * from unbeaten_week
  )
  select
    extract(year from a.quarter_start)::smallint,
    extract(quarter from a.quarter_start)::smallint,
    a.award, a.player_id, a.week_start, a.evidence
  from awards as a(quarter_start, award, player_id, week_start, evidence);
$$;
revoke all on function private.compute_group_season_awards(uuid, private.replay_match[], date[])
  from public, anon, authenticated;

-- Who holds what in a quarter's awards (as ended_season_awards returns
-- them), without the evidence. Only a change here is a correction: a later
-- Elo move that only nudges a gain or an expectation is not (owner decision,
-- 1 December 2026).
create or replace function private.award_holders(p_awards jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    pg_catalog.jsonb_agg(e.value - 'evidence' order by e.value ->> 'award', e.value ->> 'playerId', e.value ->> 'weekStart'),
    '[]'::jsonb
  )
  from pg_catalog.jsonb_array_elements(coalesce(p_awards, '[]'::jsonb)) as e(value);
$$;

revoke all on function private.award_holders(jsonb) from public, anon, authenticated;

-- The stored awards of the quarters that have ended by p_now, limited to
-- p_quarters unless it is null: one row per quarter, its awards as recorded
-- on a correction, in a stable order.
create or replace function private.ended_season_awards(
  p_group_id uuid,
  p_timezone text,
  p_now timestamptz,
  p_quarters date[] default null
)
returns table (year smallint, quarter smallint, awards jsonb)
language sql
stable
set search_path = ''
as $$
  select a.year, a.quarter,
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'award', a.award, 'playerId', a.player_id, 'weekStart', a.week_start, 'evidence', a.evidence
      ) order by a.award, a.player_id, a.week_start
    )
  from public.group_season_awards as a
  where a.group_id = p_group_id
    and (p_quarters is null or private.quarter_first_day(a.year, a.quarter) = any (p_quarters))
    and ((private.quarter_first_day(a.year, a.quarter) + interval '3 months')::timestamp
      at time zone p_timezone) <= p_now
  group by a.year, a.quarter;
$$;

revoke all on function private.ended_season_awards(uuid, text, timestamptz, date[])
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Replay, now with awards
-- ------------------------------------------------------------
-- As in 20261201140000_audit_closed_season_corrections.sql, plus the awards
-- step and the awards on correction records. Same signature and grants.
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
  -- Quarters whose awards are recomputed; null: all of them.
  v_award_quarters date[];
  v_seed_players uuid[];
  v_seed_ratings double precision[];
  v_seed_counts integer[];
  v_events integer;
  v_standings integer;
  v_awards integer;
  v_ended_before jsonb;
  v_awards_before jsonb;
  -- A group's first replay has nothing to correct: nobody has seen its standings.
  v_audit boolean;
  -- Nor its first awards.
  v_audit_awards boolean;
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
    or v_stored.timezone <> v_timezone
    -- Awards never computed (before MAR-239): compute every quarter's.
    or v_stored.awards is null;
  v_audit := v_stored.group_id is not null;
  v_audit_awards := v_stored.awards is not null;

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
    -- Awards read Elo too, which moved from the first replayed match on.
    v_award_quarters := array(
      select q.value from pg_catalog.unnest(v_quarters) as q(value)
      union
      select m.quarter_start from pg_catalog.unnest(v_matches[v_start + 1:v_count]) as m
    );
  end if;

  -- The ended quarters' standings and awards before the replay.
  if v_audit then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(b)), '[]'::jsonb) into v_ended_before
    from private.ended_season_standings(p_group_id, v_timezone, v_now, v_award_quarters) as b;
  end if;
  if v_audit_awards then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(b)), '[]'::jsonb) into v_awards_before
    from private.ended_season_awards(p_group_id, v_timezone, v_now, v_award_quarters) as b;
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

  -- Awards from the new standings and rating events. Rows that stay keep
  -- their granted_at; a changed evidence is updated in place.
  with fresh as (
    select * from private.compute_group_season_awards(
      p_group_id,
      case when v_full then v_matches
        else array(select m from pg_catalog.unnest(v_matches) as m where m.quarter_start = any (v_award_quarters))
      end,
      v_award_quarters
    )
  ),
  removed as (
    delete from public.group_season_awards as a
    where a.group_id = p_group_id
      and (v_award_quarters is null or private.quarter_first_day(a.year, a.quarter) = any (v_award_quarters))
      and not exists (
        select 1 from fresh as f
        where f.year = a.year and f.quarter = a.quarter and f.award = a.award
          and f.player_id = a.player_id and f.week_start is not distinct from a.week_start
      )
  )
  insert into public.group_season_awards as a (
    group_id, year, quarter, award, player_id, week_start, evidence, granted_at, projection_version
  )
  select p_group_id, f.year, f.quarter, f.award, f.player_id, f.week_start, f.evidence, v_now, v_version
  from fresh as f
  on conflict (group_id, year, quarter, award, player_id, week_start) do update
  set evidence = excluded.evidence,
      projection_version = excluded.projection_version
  where (a.evidence, a.projection_version) is distinct from (excluded.evidence, excluded.projection_version);

  -- Audit every ended quarter whose standings or award holders the replay changed.
  if v_audit then
    insert into public.group_season_corrections (
      group_id, year, quarter, version, season_status, cause, match_ids, changed_by, corrected_at,
      old_champions, new_champions, old_podium, new_podium, rule_version, projection_version,
      old_awards, new_awards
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
      c.rule_version, v_version,
      case when v_audit_awards then coalesce(c.old_awards, '[]'::jsonb) end,
      coalesce(c.new_awards, '[]'::jsonb)
    from (
      select s.year, s.quarter, s.rule_version, s.old_standings, s.new_standings,
        aw_old.awards as old_awards, aw_new.awards as new_awards
      from (
        select coalesce(a.year, b.year) as year, coalesce(a.quarter, b.quarter) as quarter,
          coalesce(a.rule_version, b.rule_version) as rule_version,
          b.standings as old_standings, a.standings as new_standings
        from pg_catalog.jsonb_to_recordset(v_ended_before)
          as b(year smallint, quarter smallint, rule_version smallint, standings jsonb)
        full join private.ended_season_standings(p_group_id, v_timezone, v_now, v_award_quarters) as a
          on a.year = b.year and a.quarter = b.quarter
      ) as s
      left join pg_catalog.jsonb_to_recordset(coalesce(v_awards_before, '[]'::jsonb))
        as aw_old(year smallint, quarter smallint, awards jsonb)
        on aw_old.year = s.year and aw_old.quarter = s.quarter
      left join private.ended_season_awards(p_group_id, v_timezone, v_now, v_award_quarters) as aw_new
        on aw_new.year = s.year and aw_new.quarter = s.quarter
      where s.new_standings is distinct from s.old_standings
        or (v_audit_awards
          and private.award_holders(aw_new.awards) is distinct from private.award_holders(aw_old.awards))
    ) as c
    left join public.group_seasons as gs
      on gs.group_id = p_group_id and gs.year = c.year and gs.quarter = c.quarter
    left join public.season_rule_versions as r on r.version = c.rule_version
    order by c.year, c.quarter;
  end if;

  select count(*)::integer into v_events from public.group_rating_events where group_id = p_group_id;
  select count(*)::integer into v_standings from public.group_season_standings where group_id = p_group_id;
  select count(*)::integer into v_awards from public.group_season_awards where group_id = p_group_id;

  -- As in a refresh: the row changes only when what it records changes.
  insert into public.group_projections as p (
    group_id, projection_version, timezone, eligible_matches, rating_events, standings, awards, refreshed_at
  )
  values (p_group_id, v_version, v_timezone, v_count, v_events, v_standings, v_awards, v_now)
  on conflict (group_id) do update
  set projection_version = excluded.projection_version,
      timezone = excluded.timezone,
      eligible_matches = excluded.eligible_matches,
      rating_events = excluded.rating_events,
      standings = excluded.standings,
      awards = excluded.awards,
      refreshed_at = excluded.refreshed_at
  where (p.projection_version, p.timezone, p.eligible_matches, p.rating_events, p.standings, p.awards)
    is distinct from (
      excluded.projection_version, excluded.timezone, excluded.eligible_matches,
      excluded.rating_events, excluded.standings, excluded.awards
    );
end;
$$;

revoke all on function private.replay_group_projections(uuid, timestamptz, timestamptz, uuid, timestamptz[], text, uuid[])
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Refresh and reconcile report the awards
-- ------------------------------------------------------------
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
    'standings', v_stored.standings,
    'awards', v_stored.awards
  );
end;
$$;

revoke all on function public.refresh_group_projections(uuid) from public, anon, authenticated;
grant execute on function public.refresh_group_projections(uuid) to service_role;

-- As in slice 1, plus awards: the stored awards against awards computed from
-- the stored standings and rating events (themselves checked above).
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
  v_awards jsonb;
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

  with fresh as (
    select a.year, a.quarter, a.award, a.player_id, a.week_start, a.evidence, v_version as projection_version
    from private.compute_group_season_awards(p_group_id, v_matches) as a
  ),
  stored as (
    select a.year, a.quarter, a.award, a.player_id, a.week_start, a.evidence, a.projection_version
    from public.group_season_awards as a
    where a.group_id = p_group_id
  )
  select pg_catalog.jsonb_build_object(
    'stored', (select count(*) from stored),
    'fresh', (select count(*) from fresh),
    'missing', (select count(*) from (select * from fresh except all select * from stored) as x),
    'unexpected', (select count(*) from (select * from stored except all select * from fresh) as x)
  )
  into v_awards;

  return pg_catalog.jsonb_build_object(
    'groupId', p_group_id,
    'projectionVersion', v_version,
    'storedVersion', v_stored_version,
    'eligibleMatches', pg_catalog.cardinality(v_matches),
    'ratingEvents', v_events,
    'standings', v_standings,
    'awards', v_awards,
    'inSync', v_stored_version is not distinct from v_version
      and (v_events ->> 'missing')::integer = 0 and (v_events ->> 'unexpected')::integer = 0
      and (v_standings ->> 'missing')::integer = 0 and (v_standings ->> 'unexpected')::integer = 0
      and (v_awards ->> 'missing')::integer = 0 and (v_awards ->> 'unexpected')::integer = 0
  );
end;
$$;

revoke all on function public.reconcile_group_projections(uuid) from public, anon, authenticated;
grant execute on function public.reconcile_group_projections(uuid) to service_role;

-- ------------------------------------------------------------
-- Backfill: every group's awards for every quarter, granted now (the
-- retrospective grant). Standings and Elo are unchanged, so no correction is
-- recorded, and a group's first awards are not a correction either.
-- ------------------------------------------------------------
do $$
begin
  perform public.refresh_group_projections(g.id) from public.groups as g order by g.id;
end;
$$;
