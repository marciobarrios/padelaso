-- ============================================================
-- Competition reconciliation (MAR-331). Read-only.
-- ============================================================
-- One row per group: does what is stored (Elo rating events, season
-- standings, awards, closure snapshots) match a fresh chronological replay of
-- the group's matches? Runbook: plans/competition-runbook.md.
--
-- It is a single SELECT that only calls stable or immutable functions, so it
-- writes nothing. Run it in a read-only session to be sure:
--
--   pnpm exec supabase db query --db-url "$DB_URL?options=-c%20default_transaction_read_only%3Don" \
--     -f supabase/ops/competition_reconciliation.sql
--
-- Columns (every count should be 0; groups with a problem come first):
--   in_sync                   every check below passes
--   projection_version_ok     stored rows come from the current replay rules
--                             (a group that never had an eligible match has
--                             no projection row yet, and passes)
--   eligible_matches          matches the replay counts
--   elo_missing/_unexpected   rating events a rebuild would add / remove
--                             (a changed row counts in both)
--   standings_missing/_unexpected, awards_missing/_unexpected   the same for
--                             season standings and awards. Awards are computed
--                             from the stored standings and Elo, so they equal
--                             a fresh replay whenever those two are in sync.
--   elo_chain_breaks          stored rating events that don't follow from the
--                             player's previous one: rating_before is not the
--                             last rating_after (1500 for a first match), the
--                             match count skips, K or calibration is wrong, or
--                             the rating change or expectation doesn't add up.
--                             Checked on the stored rows alone, independently
--                             of the replay code.
--   elo_cross_quarter_breaks  the breaks where the previous match is in an
--                             earlier quarter: Elo must carry over, never reset
--   season_gaps               missing quarters between the group's first and
--                             last season
--   snapshot_drift            closed quarters whose latest snapshot is not the
--                             stored table and award holders (a correction
--                             should have added a version)
--   state_mismatch            group_projections (version, timezone, counts)
--                             disagrees with the stored rows
-- ------------------------------------------------------------
with reconciled as (
  select g.id as group_id, g.name as group_name, g.timezone, g.seasons_enabled,
    public.reconcile_group_projections(g.id) as r
  from public.groups as g
),
chain as (
  select e.group_id,
    count(*) filter (where e.broken) as breaks,
    count(*) filter (where e.broken and e.previous_quarter < e.quarter) as cross_quarter_breaks
  from (
    select ev.group_id,
      private.season_quarter_start(ev.played_at, g.timezone) as quarter,
      pg_catalog.lag(private.season_quarter_start(ev.played_at, g.timezone)) over w as previous_quarter,
      ev.match_number <> pg_catalog.row_number() over w
        or abs(ev.rating_before - coalesce(pg_catalog.lag(ev.rating_after) over w, 1500)) > 1e-9
        or ev.k <> case when ev.match_number <= 10 then 64 else 32 end
        or ev.provisional <> (ev.match_number <= 10)
        or abs(ev.expected - 1 / (1 + pg_catalog.power(10::double precision, (ev.opponent_rating - ev.team_rating) / 400))) > 1e-9
        or abs(ev.rating_after - (ev.rating_before + ev.k * (ev.actual::double precision - ev.expected))) > 1e-9
        as broken
    from public.group_rating_events as ev
    join public.groups as g on g.id = ev.group_id
    window w as (partition by ev.group_id, ev.player_id order by ev.sequence)
  ) as e
  group by e.group_id
),
seasons as (
  select s.group_id,
    max(s.year * 4 + s.quarter) - min(s.year * 4 + s.quarter) + 1 - count(*) as gaps
  from public.group_seasons as s
  group by s.group_id
),
latest_snapshot as (
  select distinct on (s.group_id, s.year, s.quarter) s.group_id, s.year, s.quarter, s.standings, s.awards
  from public.group_season_snapshots as s
  order by s.group_id, s.year, s.quarter, s.version desc
),
snapshots as (
  select l.group_id,
    count(*) filter (
      where l.standings is distinct from c.standings
        or (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_array(a ->> 'award', a ->> 'playerId', a ->> 'weekStart')
            order by a ->> 'award', a ->> 'playerId', a ->> 'weekStart'
          )
          from pg_catalog.jsonb_array_elements(l.awards) as a
        ) is distinct from (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_array(a ->> 'award', a ->> 'playerId', a ->> 'weekStart')
            order by a ->> 'award', a ->> 'playerId', a ->> 'weekStart'
          )
          from pg_catalog.jsonb_array_elements(c.awards) as a
        )
    ) as drift
  from latest_snapshot as l
  cross join lateral private.season_snapshot_content(l.group_id, l.year, l.quarter) as c
  group by l.group_id
),
report as (
  select x.group_id, x.group_name, x.seasons_enabled, n.eligible_matches,
    -- A group that never had an eligible match has no projection row yet:
    -- nothing to store, so that is in sync.
    n.stored_version is not distinct from n.current_version
      or (p.group_id is null and n.eligible_matches = 0 and n.stored_rows = 0) as projection_version_ok,
    (x.r -> 'ratingEvents' ->> 'missing')::integer as elo_missing,
    (x.r -> 'ratingEvents' ->> 'unexpected')::integer as elo_unexpected,
    (x.r -> 'standings' ->> 'missing')::integer as standings_missing,
    (x.r -> 'standings' ->> 'unexpected')::integer as standings_unexpected,
    (x.r -> 'awards' ->> 'missing')::integer as awards_missing,
    (x.r -> 'awards' ->> 'unexpected')::integer as awards_unexpected,
    coalesce(ch.breaks, 0) as elo_chain_breaks,
    coalesce(ch.cross_quarter_breaks, 0) as elo_cross_quarter_breaks,
    coalesce(se.gaps, 0) as season_gaps,
    coalesce(sn.drift, 0) as snapshot_drift,
    p.group_id is not null
      and (p.projection_version, p.timezone, p.eligible_matches, p.rating_events, p.standings, p.awards)
        is distinct from (
          n.stored_version, x.timezone, n.eligible_matches,
          (x.r -> 'ratingEvents' ->> 'stored')::integer, (x.r -> 'standings' ->> 'stored')::integer,
          (x.r -> 'awards' ->> 'stored')::integer
        ) as state_mismatch
  from reconciled as x
  cross join lateral (
    select (x.r ->> 'storedVersion')::smallint as stored_version,
      (x.r ->> 'projectionVersion')::smallint as current_version,
      (x.r ->> 'eligibleMatches')::integer as eligible_matches,
      (x.r -> 'ratingEvents' ->> 'stored')::integer + (x.r -> 'standings' ->> 'stored')::integer
        + (x.r -> 'awards' ->> 'stored')::integer as stored_rows
  ) as n
  left join public.group_projections as p on p.group_id = x.group_id
  left join chain as ch on ch.group_id = x.group_id
  left join seasons as se on se.group_id = x.group_id
  left join snapshots as sn on sn.group_id = x.group_id
)
select group_id, group_name, seasons_enabled,
  projection_version_ok
    and elo_missing + elo_unexpected + standings_missing + standings_unexpected
      + awards_missing + awards_unexpected + elo_chain_breaks + season_gaps + snapshot_drift = 0
    and not state_mismatch as in_sync,
  projection_version_ok, eligible_matches,
  elo_missing, elo_unexpected, standings_missing, standings_unexpected, awards_missing, awards_unexpected,
  elo_chain_breaks, elo_cross_quarter_breaks, season_gaps, snapshot_drift, state_mismatch
from report
order by in_sync, group_name, group_id;
