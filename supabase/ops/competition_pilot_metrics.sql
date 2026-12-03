-- ============================================================
-- Competition pilot metrics (MAR-334). Read-only.
-- ============================================================
-- Two rows per group: the weeks before the pilot started and the weeks since,
-- side by side. Built only from what the app already stores (matches, Elo
-- rating events, match votes and highlights); it returns group-level numbers,
-- never a player's id, name or email. How to read it, and what not to
-- conclude from it: plans/competition-pilot-metrics.md.
--
-- A single SELECT calling only immutable functions, so it writes nothing.
-- Edit the three params lines below, then run:
--
--   pnpm exec supabase db query --linked -o table -f supabase/ops/competition_pilot_metrics.sql
--
-- Windows are whole weeks of local days in each group's timezone, the same
-- length on both sides: the weeks since pilot_start that have fully ended, up
-- to `weeks`.
--   before  the weeks that end the day before pilot_start
--   after   the weeks from pilot_start
-- Only matches that count for competition: finished, four different players
-- and at least one played set. A match belongs to the day it was played.
--
-- Columns:
--   first_day, last_day        the window, in local days (empty while weeks = 0)
--   weeks                      complete weeks in the window
--   matches, matches_per_week  matches played
--   active_players             players with at least one match
--   weekly_active_players      players per week, averaged over every week of
--                              the window (a week without matches counts as 0)
--   repeat_players_pct         active players who played in 2+ different weeks
--                              (empty for a 1-week window)
--   elo_sd, elo_range          spread of the active players' Elo at the end of
--                              the window: standard deviation and max - min
--   partnerships               different teammate pairs that played
--   partnership_coverage_pct   those pairs out of every pair the active
--                              players could have formed
--   new_partnerships           pairs that had never played together before
--                              the window
--   votes_per_match            match votes per match, cast before the window
--                              ended (later votes on old matches don't count)
--   highlights_per_match       highlights (match events) per match, recorded
--                              before the window ended
-- ------------------------------------------------------------
with params as (
  select
    date '2026-12-01' as pilot_start,  -- first day of the pilot (local)
    8 as weeks,                         -- at most this many weeks on each side
    null::uuid[] as group_ids           -- null: every group with matches; or '{<group id>,<group id>}'::uuid[]
),
windows as (
  select g.id as group_id, g.name as group_name, g.seasons_enabled, g.timezone,
    w.period, w.first_day, w.weeks,
    w.first_day::timestamp at time zone g.timezone as starts_at,
    (w.first_day + 7 * w.weeks)::timestamp at time zone g.timezone as ends_at
  from public.groups as g
  cross join params as p
  -- Complete weeks since pilot_start, so both windows have the same length.
  cross join lateral (
    select least(p.weeks, greatest(0, ((now() at time zone g.timezone)::date - p.pilot_start) / 7)) as weeks
  ) as n
  cross join lateral (
    values ('before', p.pilot_start - 7 * n.weeks, n.weeks), ('after', p.pilot_start, n.weeks)
  ) as w (period, first_day, weeks)
  where p.group_ids is null or g.id = any (p.group_ids)
),
eligible as materialized (
  select w.group_id, w.period, m.id, m.team1, m.team2,
    ((m.date at time zone w.timezone)::date - w.first_day) / 7 as week
  from windows as w
  join public.matches as m
    on m.group_id = w.group_id and m.date >= w.starts_at and m.date < w.ends_at
  where private.match_is_season_eligible(m.finished_at, m.team1, m.team2, m.sets)
),
player_weeks as (
  select distinct e.group_id, e.period, e.week, p.player_id
  from eligible as e
  cross join lateral pg_catalog.unnest(e.team1 || e.team2) as p (player_id)
),
active as (
  select group_id, period, player_id, count(*) as weeks_played
  from player_weeks
  group by group_id, period, player_id
),
pairs as (
  select distinct e.group_id, e.period, least(t.team[1], t.team[2]) as a, greatest(t.team[1], t.team[2]) as b
  from eligible as e
  cross join lateral (values (e.team1), (e.team2)) as t (team)
),
ratings as (
  select a.group_id, a.period, (
    select ev.rating_after
    from public.group_rating_events as ev
    where ev.group_id = a.group_id and ev.player_id = a.player_id and ev.played_at < w.ends_at
    order by ev.sequence desc
    limit 1
  ) as rating
  from active as a
  join windows as w using (group_id, period)
),
summary as (
  select w.group_id, w.period,
    (select count(*) from eligible as e where (e.group_id, e.period) = (w.group_id, w.period)) as matches,
    (select count(*) from active as a where (a.group_id, a.period) = (w.group_id, w.period)) as active_players,
    (select count(*) from active as a
      where (a.group_id, a.period) = (w.group_id, w.period) and a.weeks_played >= 2) as repeat_players,
    (select count(*) from player_weeks as pw where (pw.group_id, pw.period) = (w.group_id, w.period)) as player_weeks,
    (select pg_catalog.stddev_pop(r.rating) from ratings as r
      where (r.group_id, r.period) = (w.group_id, w.period)) as elo_sd,
    (select max(r.rating) - min(r.rating) from ratings as r
      where (r.group_id, r.period) = (w.group_id, w.period)) as elo_range,
    (select count(*) from pairs as pr where (pr.group_id, pr.period) = (w.group_id, w.period)) as partnerships,
    (select count(*) from pairs as pr
      where (pr.group_id, pr.period) = (w.group_id, w.period)
        and not exists (
          select 1 from public.matches as m
          where m.group_id = w.group_id and m.date < w.starts_at
            and private.match_is_season_eligible(m.finished_at, m.team1, m.team2, m.sets)
            and (m.team1 @> array[pr.a, pr.b] or m.team2 @> array[pr.a, pr.b])
        )) as new_partnerships,
    (select count(*) from eligible as e join public.match_votes as v on v.match_id = e.id
      where (e.group_id, e.period) = (w.group_id, w.period) and v.created_at < w.ends_at) as votes,
    (select count(*) from eligible as e join public.match_events as h on h.match_id = e.id
      where (e.group_id, e.period) = (w.group_id, w.period) and h.created_at < w.ends_at) as highlights
  from windows as w
)
select w.group_id, w.group_name, w.seasons_enabled, w.period,
  -- As text: the CLI prints a date column as a midnight UTC timestamp. Empty
  -- until the pilot's first week has ended: nothing to compare yet.
  case when w.weeks > 0 then w.first_day::text end as first_day,
  case when w.weeks > 0 then (w.first_day + 7 * w.weeks - 1)::text end as last_day, w.weeks,
  s.matches,
  round(s.matches::numeric / nullif(w.weeks, 0), 1) as matches_per_week,
  s.active_players,
  round(s.player_weeks::numeric / nullif(w.weeks, 0), 1) as weekly_active_players,
  -- In a 1-week window nobody can play in two weeks.
  case when w.weeks >= 2 then round(100.0 * s.repeat_players / nullif(s.active_players, 0), 1) end
    as repeat_players_pct,
  round(s.elo_sd::numeric) as elo_sd,
  round(s.elo_range::numeric) as elo_range,
  s.partnerships,
  round(100.0 * s.partnerships / nullif(s.active_players * (s.active_players - 1) / 2, 0), 1)
    as partnership_coverage_pct,
  s.new_partnerships,
  round(s.votes::numeric / nullif(s.matches, 0), 1) as votes_per_match,
  round(s.highlights::numeric / nullif(s.matches, 0), 1) as highlights_per_match
from windows as w
join summary as s using (group_id, period)
cross join params as p
-- Named groups always show, so a pilot group that stopped playing shows its
-- zeros; without names, only groups with a match in either window.
where p.group_ids is not null or exists (select 1 from eligible as e where e.group_id = w.group_id)
order by w.group_name, w.group_id, w.period desc;
