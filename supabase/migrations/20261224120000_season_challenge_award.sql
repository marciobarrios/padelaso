-- MAR-779: when a group meets its season challenge (MAR-778), everyone who
-- played that season holds an award. Mirrors challengeMet in
-- packages/domain/src/season-awards.ts.
--
--   * group_season_awards accepts 'challenge_met'.
--   * private.compute_group_season_awards grants it to every player in the
--     season's standings once the season's matches reach the stored goal.
--     Everything else about awards applies as is: the replay grants and
--     withdraws it, a change to an ended season writes a correction, closures
--     snapshot it, and deleted players drop out with the standings.
--   * Storing a goal recomputes that season's awards: a season's challenge is
--     stored on its first read, which can be after enough matches were played.
--
-- Challenges stored before this get their award at the end of this file. No
-- other award changes, so the projection version stays the same.
-- No grant or policy changes. Operations: plans/competition-projections.md.

alter table public.group_season_awards drop constraint group_season_awards_award_check;
alter table public.group_season_awards add constraint group_season_awards_award_check check (award in (
  'champion', 'podium', 'most_improved', 'best_win_rate', 'on_fire',
  'giant_killer', 'dream_team', 'unbeaten_week', 'most_matches', 'challenge_met'
));

-- As in 20261209090000_share_season_entries_and_quarter_end.sql, plus
-- challenge_met. Same signature and grants.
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
  -- Challenge met: the group's matches of the quarter reached its stored goal,
  -- so everyone in the table holds it, whatever their result.
  challenge_met as (
    select s.quarter_start, 'challenge_met', s.player_id, null::date,
      pg_catalog.jsonb_build_object('matches', s.matches, 'goal', c.goal)
    from standings as s
    join public.group_season_challenges as c
      on c.group_id = p_group_id and private.quarter_first_day(c.year, c.quarter) = s.quarter_start
    where c.goal <= (
      select count(*) from pg_catalog.unnest(p_matches) as m where m.quarter_start = s.quarter_start
    )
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
    union all select * from challenge_met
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
-- A stored goal recomputes its season's awards
-- ------------------------------------------------------------
-- Replays from after the last match, so no rating changes: only the season's
-- own standings and awards are computed again.
create function private.award_season_challenge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.replay_group_projections(
    new.group_id,
    p_from_date => 'infinity',
    p_dates => array(
      select s.starts_at from public.group_seasons as s
      where s.group_id = new.group_id and s.year = new.year and s.quarter = new.quarter
    )
  );
  return null;
end;
$$;

revoke all on function private.award_season_challenge() from public, anon, authenticated;

create trigger group_season_challenges_award
  after insert on public.group_season_challenges
  for each row execute function private.award_season_challenge();

-- Challenges stored before this migration.
do $$
declare
  v_group uuid;
begin
  for v_group in select distinct c.group_id from public.group_season_challenges as c order by c.group_id loop
    perform private.replay_group_projections(v_group);
  end loop;
end;
$$;
