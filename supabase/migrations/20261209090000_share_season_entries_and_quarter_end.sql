-- MAR-270: standings and awards share one source for who counts in a quarter
-- and how each match ends for them, and every season function reads a
-- quarter's end from one helper. Results are unchanged, so the projection
-- version stays the same.

-- ------------------------------------------------------------
-- When a quarter ends
-- ------------------------------------------------------------
-- The instant a quarter ends in p_timezone (midnight of the next quarter's
-- first local day), plus p_grace_days local days: with them, when a season
-- closes. Days are added before the timezone, so a DST change in between
-- doesn't move the deadline off midnight.
create or replace function private.quarter_ends_at(
  p_year smallint,
  p_quarter smallint,
  p_timezone text,
  p_grace_days integer default 0
)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (private.quarter_first_day(p_year, p_quarter) + interval '3 months'
    + pg_catalog.make_interval(days => p_grace_days))::timestamp at time zone p_timezone;
$$;

revoke all on function private.quarter_ends_at(smallint, smallint, text, integer)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Who played each match, and how it ended for them
-- ------------------------------------------------------------
-- One row per counted player per match of p_matches. A deleted player drops
-- out from the quarter they were deleted in on; their matches still count for
-- the other three. ord is the match's position in p_matches (replay order).
-- Standings and awards both read these rows.
create or replace function private.group_match_entries(p_group_id uuid, p_matches private.replay_match[])
returns table (
  quarter_start date,
  ord bigint,
  match_id uuid,
  played_at timestamptz,
  player_id uuid,
  team integer,
  outcome text,
  games_for integer,
  games_against integer
)
language sql
stable
set search_path = ''
as $$
  with deleted as (
    select d.id, private.season_quarter_start(d.deleted_at, g.timezone) as from_quarter
    from public.players as d
    join public.groups as g on g.id = d.group_id
    where d.group_id = p_group_id and d.deleted_at is not null
  )
  select
    m.quarter_start, m.ordinality, m.id, m.played_at, p.player_id, p.team,
    case
      when m.team1_sets = m.team2_sets then 'draw'
      when (m.team1_sets > m.team2_sets) = (p.team = 1) then 'win'
      else 'loss'
    end,
    case when p.team = 1 then m.team1_games else m.team2_games end,
    case when p.team = 1 then m.team2_games else m.team1_games end
  from pg_catalog.unnest(p_matches) with ordinality as m
  cross join lateral (
    select t.player_id, 1 as team from pg_catalog.unnest(m.team1) as t(player_id)
    union all
    select t.player_id, 2 as team from pg_catalog.unnest(m.team2) as t(player_id)
  ) as p
  where not exists (
    select 1 from deleted as d
    where d.id = p.player_id and m.quarter_start >= d.from_quarter
  );
$$;

revoke all on function private.group_match_entries(uuid, private.replay_match[])
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Standings and awards read the shared entries
-- ------------------------------------------------------------
-- As in 20261201100000_keep_results_on_player_deletion.sql.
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
    select e.quarter_start, e.player_id, e.outcome, e.games_for, e.games_against
    from private.group_match_entries(p_group_id, p_matches) as e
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

-- As in 20261201160000_group_season_awards.sql.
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
  -- Each scoped match's rating events, read once. A match counts for Giant
  -- Killer only when none of its four players was calibrating.
  events as (
    select r.match_id, r.player_id, r.result, r.expected, r.team_rating, r.opponent_rating,
      r.rating_before, r.rating_after,
      pg_catalog.bool_or(r.provisional) over (partition by r.match_id) as any_provisional
    from public.group_rating_events as r
    where r.group_id = p_group_id and r.match_id in (
      select m.id from pg_catalog.unnest(p_matches) as m
      where p_quarters is null or m.quarter_start = any (p_quarters)
    )
  ),
  -- The counted entries of the scoped quarters, as in the standings, with
  -- their rating events.
  entries as (
    select
      e.quarter_start, e.ord, e.match_id, e.player_id, e.team,
      pg_catalog.date_trunc('week', e.played_at at time zone grp.timezone)::date as week_start,
      e.outcome, e.games_for - e.games_against as game_difference,
      r.rating_before, r.rating_after, r.expected, r.team_rating, r.opponent_rating, r.any_provisional
    from private.group_match_entries(p_group_id, p_matches) as e
    cross join grp
    join events as r on r.match_id = e.match_id and r.player_id = e.player_id
    where p_quarters is null or e.quarter_start = any (p_quarters)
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

-- ------------------------------------------------------------
-- Every quarter end comes from quarter_ends_at
-- ------------------------------------------------------------
-- As in 20261201140000_audit_closed_season_corrections.sql.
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
    and private.quarter_ends_at(s.year, s.quarter, p_timezone) <= p_now
  group by s.year, s.quarter;
$$;

revoke all on function private.ended_season_standings(uuid, text, timestamptz, date[])
  from public, anon, authenticated;

-- As in 20261201160000_group_season_awards.sql.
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
    and private.quarter_ends_at(a.year, a.quarter, p_timezone) <= p_now
  group by a.year, a.quarter;
$$;

revoke all on function private.ended_season_awards(uuid, text, timestamptz, date[])
  from public, anon, authenticated;

-- As in 20261201160000_group_season_awards.sql. Same signature and grants.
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
        private.quarter_ends_at(c.year, c.quarter, v_timezone, r.grace_days)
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

-- As in 20261130150000_group_season_lifecycle.sql.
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
