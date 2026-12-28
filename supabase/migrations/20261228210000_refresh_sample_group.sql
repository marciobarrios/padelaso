-- MAR-835: the sample group (MAR-832) keeps itself recent. Its matches are
-- dated back from the day it's built, by a script someone had to remember to
-- run; now a scheduled job rebuilds it every day.
--
--   * private.refresh_sample_group() is that script, which it replaces, with
--     one more match on the first morning of each quarter. The job runs after
--     that match ends, so a new season is empty for half a day at most.
--   * Every day, not every week: private.health_problems() tells the owner
--     about a job whose last three runs failed, and runs are kept for a week.
--   * The job only writes to the sample group. By hand, to not wait for it:
--     select private.refresh_sample_group();
--
-- New objects only: nothing existing changes.
--
-- Rollback: select cron.unschedule('refresh-sample-group'); drop the function.
-- The sample stays as the last run left it.

-- Builds the made-up group people explore before creating their own, from
-- scratch: 8 players and 60 to 80 matches over the last 17 to 21 weeks, with
-- highlights, votes, one or two closed seasons with their awards, the current
-- season and Elo. Everything is picked from fixed seeds, so the players keep
-- their IDs and personalities, and running it twice on the same day gives the
-- same group. People looking at the sample see the old one until the new one is
-- complete.
create function private.refresh_sample_group(p_now timestamptz default pg_catalog.now())
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  c_group constant uuid := private.sample_group_id();
  c_timezone constant text := 'Europe/Madrid';
  c_weeks constant integer := 21;
  -- Monday of the first week.
  v_first constant date :=
    pg_catalog.date_trunc('week', p_now at time zone c_timezone)::date - 7 * c_weeks;
  v_season record;
  -- The first match's day: a first season of under four weeks is left out.
  v_start date := v_first;
begin
  -- Two runs at once take turns, as everything about the group is deleted first.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sample_group', 0));

  if private.season_quarter_start(p_now - 7 * (c_weeks - 4) * interval '1 day', c_timezone)
    > private.season_quarter_start(v_first::timestamp at time zone c_timezone, c_timezone) then
    v_start := (private.season_quarter_start(v_first::timestamp at time zone c_timezone, c_timezone)
      + interval '3 months')::date;
  end if;

  -- Fixed random numbers from 0 to 1, by seed.
  create or replace function pg_temp.dice(p_seed text) returns double precision
  language sql immutable as $fn$
    select ('x' || pg_catalog.substr(pg_catalog.md5(p_seed), 1, 8))::bit(32)::bigint / 4294967296.0;
  $fn$;
  -- Fixed IDs that are valid version 4 UUIDs, which the apps check.
  create or replace function pg_temp.sample_id(p_seed text) returns uuid
  language sql immutable as $fn$
    select overlay(overlay(pg_catalog.md5('sample:' || p_seed) placing '4' from 13) placing '8' from 17)::uuid;
  $fn$;

  delete from public.groups where id = c_group;

  -- The apps show the name in the reader's language; this one is a fallback.
  insert into public.groups (id, name, emoji, timezone, created_at)
  values (c_group, 'Padelaso', '🎾', c_timezone, v_start::timestamp at time zone c_timezone);

  -- skill: Elo-like level. keenness: how often they play. favourite: the
  -- highlight they are known for.
  create temporary table sample_players as
  select pg_temp.sample_id('player:' || p.name) as id, p.*
  from (values
    ('Lucía', '🦊', 1640, 1.0, 'dejada_imposible'),
    ('Hugo',  '🐯', 1610, 1.6, 'por_4_metros'),
    ('Marta', '🚀', 1570, 1.3, 'ace'),
    ('Diego', '🔥', 1530, 1.0, 'remate'),
    ('Carla', '🦄', 1500, 1.4, 'salvada_top'),
    ('Leo',   '🐻', 1460, 0.8, 'tocaste_techo'),
    ('Nora',  '⚡', 1430, 1.1, 'cinta'),
    ('Bruno', '🦁', 1370, 0.9, 'remate_red')
  ) as p(name, emoji, skill, keenness, favourite);

  insert into public.players (id, name, emoji, group_id, created_at)
  select p.id, p.name, p.emoji, c_group, v_start::timestamp at time zone c_timezone
  from sample_players as p;

  -- Three or four matches a week, never one that hasn't been played yet.
  create temporary table sample_matches as
  select slots.seed, slots.starts_at, drawn.players[1:2] as team1, drawn.players[3:4] as team2
  from (
    select w || ':' || s.day || ':' || s.start as seed,
      (v_first + 7 * w + s.day + s.start) at time zone c_timezone as starts_at
    from pg_catalog.generate_series(0, c_weeks) as w
    cross join (values (1, time '20:00'), (3, time '19:30'), (5, time '10:30'), (5, time '12:00')) as s(day, start)
    where s.start <> time '12:00' or pg_temp.dice('second:' || w) < 0.4
    -- And one on the first morning of each quarter, so its season never waits
    -- days for a match.
    union all
    select 'opening:' || extract(quarter from q.starts_on), (q.starts_on + time '10:00') at time zone c_timezone
    from (
      select distinct private.season_quarter_start((v_first + 7 * w)::timestamp at time zone c_timezone, c_timezone)
        as starts_on
      from pg_catalog.generate_series(0, c_weeks) as w
      union select private.season_quarter_start(p_now, c_timezone)
    ) as q
  ) as slots
  -- The four who play, keener players more often, in a random order.
  cross join lateral (
    select pg_catalog.array_agg(four.id order by pg_temp.dice(slots.seed || ':side:' || four.name)) as players
    from (
      select p.id, p.name from sample_players as p
      order by pg_catalog.power(pg_temp.dice(slots.seed || ':plays:' || p.name), 1 / p.keenness) desc
      limit 4
    ) as four
  ) as drawn
  where slots.starts_at >= v_start::timestamp at time zone c_timezone
    and slots.starts_at < p_now - interval '2 hours';

  -- Best of three. The better team wins more sets.
  create temporary table sample_results as
  with chances as (
    select m.*, 1 / (1 + pg_catalog.power(10, (
      (select sum(p.skill) from sample_players as p where p.id = any (m.team2))
      - (select sum(p.skill) from sample_players as p where p.id = any (m.team1))
    ) / 400.0)) as chance
    from sample_matches as m
  ),
  played as (
    select c.seed, n, pg_temp.dice(c.seed || ':set:' || n) < c.chance as team1_won,
      (array['6-4', '6-3', '7-5', '6-2', '6-4', '7-6', '6-3', '6-1', '6-4', '6-2'])[
        1 + pg_catalog.floor(10 * pg_temp.dice(c.seed || ':games:' || n))::integer] as score
    from chances as c cross join pg_catalog.generate_series(1, 3) as n
  ),
  counted as (
    select p.*, sum(p.team1_won::integer) over earlier as team1_sets, count(*) over earlier as sets
    from played as p
    window earlier as (partition by p.seed order by p.n rows between unbounded preceding and 1 preceding)
  )
  select m.*, r.sets, r.team1_won, pg_temp.sample_id('match:' || m.seed) as id
  from sample_matches as m
  join (
    select c.seed,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'team1Score', pg_catalog.split_part(c.score, '-', case when c.team1_won then 1 else 2 end)::integer,
        'team2Score', pg_catalog.split_part(c.score, '-', case when c.team1_won then 2 else 1 end)::integer
      ) order by c.n) as sets,
      sum(c.team1_won::integer) = 2 as team1_won
    from counted as c
    -- The third set only at one all.
    where c.n < 3 or c.team1_sets = 1
    group by c.seed
  ) as r using (seed);

  -- Each season is created while it's running, as it is for a real group:
  -- otherwise the apps mark it as worked out afterwards.
  for v_season in
    select distinct private.season_quarter_start(d, c_timezone) as starts_on
    from (select m.starts_at from sample_matches as m union all select p_now) as days(d)
    order by 1
  loop
    perform private.sync_group_seasons(
      c_group, least(p_now, (v_season.starts_on + 1)::timestamp at time zone c_timezone));
  end loop;
  -- They close at the end, once they have their matches.
  update public.group_seasons set status = 'closing', closed_at = null
  where group_id = c_group and status = 'closed';

  insert into public.matches (id, group_id, date, created_at, finished_at, court_number, team1, team2, sets)
  select r.id, c_group, r.starts_at, r.starts_at, r.starts_at + interval '90 minutes',
    1 + pg_catalog.floor(6 * pg_temp.dice(r.seed || ':court'))::integer, r.team1, r.team2, r.sets
  from sample_results as r
  order by r.starts_at;

  -- 4 to 9 highlights a match, half of them the player's favourite.
  insert into public.match_events (id, match_id, player_id, type, created_at)
  select pg_temp.sample_id('event:' || r.seed || ':' || n), r.id, p.id,
    case when pg_temp.dice(r.seed || ':fav:' || n) < 0.5 then p.favourite
      else (array['remate_red', 'ace', 'doble_falta', 'remate', 'dejada_imposible', 'tomahawk', 'salvada_top',
        'por_4_metros', 'por_3_metros', 'grito_guerra', 'cinta', 'pelotazo', 'por_debajo_piernas',
        'tocaste_techo', 'por_la_puerta'])[1 + pg_catalog.floor(15 * pg_temp.dice(r.seed || ':type:' || n))::integer]
    end,
    r.starts_at + n * interval '9 minutes'
  from sample_results as r
  cross join pg_catalog.generate_series(1, 4 + pg_catalog.floor(6 * pg_temp.dice(r.seed || ':events'))::integer) as n
  join sample_players as p
    on p.id = (r.team1 || r.team2)[1 + pg_catalog.floor(4 * pg_temp.dice(r.seed || ':who:' || n))::integer]
  order by r.starts_at, n;

  -- Most players vote, for someone else, and more often for a winner.
  insert into public.match_votes (id, match_id, voter_player_id, voted_for_player_id, vote_type, created_at)
  select pg_temp.sample_id('vote:' || r.seed || ':' || kind || ':' || voter.name), r.id, voter.id, choice.id, kind,
    r.starts_at + interval '2 hours'
  from sample_results as r
  cross join pg_catalog.unnest(array['mvp', 'jugada_del_partido']) as kind
  join sample_players as voter on voter.id = any (r.team1 || r.team2)
  cross join lateral (
    select p.id from sample_players as p
    where p.id = any (r.team1 || r.team2) and p.id <> voter.id
    order by pg_temp.dice(r.seed || ':' || kind || ':' || p.name)
      + 0.4 * pg_temp.dice(r.seed || ':' || kind || ':' || voter.name || ':' || p.name)
      + case when (p.id = any (r.team1)) = r.team1_won then 0.4 else 0 end desc
    limit 1
  ) as choice
  where pg_temp.dice(r.seed || ':' || kind || ':votes:' || voter.name) < 0.85;

  -- The goals the apps would have set (seasonChallengeGoal in @padelaso/domain).
  insert into public.group_season_challenges (group_id, year, quarter, goal)
  select c_group, s.year, s.quarter,
    case when before.matches is null then 12
      else greatest(6, before.matches + greatest(2, pg_catalog.ceil(before.matches / 10.0))) end::smallint
  from public.group_seasons as s
  left join lateral (
    select count(*) as matches from public.matches as m
    where m.group_id = c_group and m.date < s.starts_at
    group by private.season_quarter_start(m.date, c_timezone)
    order by private.season_quarter_start(m.date, c_timezone) desc
    limit 1
  ) as before on true
  where s.group_id = c_group
  order by s.starts_on;

  -- Adding the goals of past seasons counts as correcting them. Awards count
  -- as granted now. Neither is part of the story.
  delete from public.group_season_corrections where group_id = c_group;
  update public.group_season_awards as a
  set granted_at = s.ends_at - interval '1 day'
  from public.group_seasons as s
  where a.group_id = c_group and s.group_id = c_group and s.year = a.year and s.quarter = a.quarter
    and s.ends_at < p_now;

  -- Closes each season on the day it was due, with its final result.
  for v_season in
    select s.closes_at from public.group_seasons as s
    where s.group_id = c_group and s.closes_at <= p_now
    order by s.starts_on
  loop
    perform private.close_group_seasons(c_group, v_season.closes_at);
  end loop;

  drop table sample_results, sample_matches, sample_players;
end;
$$;

revoke all on function private.refresh_sample_group(timestamptz) from public, anon, authenticated;

select cron.schedule('refresh-sample-group', '30 11 * * *', 'select private.refresh_sample_group()');
