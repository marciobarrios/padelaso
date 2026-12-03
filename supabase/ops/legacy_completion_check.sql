-- ============================================================
-- Legacy completion check (MAR-331). Read-only.
-- ============================================================
-- 20261130150000_group_season_lifecycle.sql added matches.finished_at and
-- marked every match recorded before it with a played set as finished
-- (finished_at = created_at). A legacy match it missed would count nowhere:
-- it is absent from both the stored projection and a fresh replay, so the
-- reconciliation can't see it. Runbook: plans/competition-runbook.md.
--
-- One row. ok is true when no match recorded before the migration has a
-- played set and an empty finished_at; unfinished_match_ids lists any that do.
-- A single SELECT, so it writes nothing. Run it in a read-only session:
--
--   pnpm exec supabase db query --db-url "$DB_URL?options=-c%20default_transaction_read_only%3Don" \
--     -f supabase/ops/legacy_completion_check.sql
-- ------------------------------------------------------------
with cutoff as (
  -- When the migration was applied: its backfill created the seasons of every
  -- group that existed then, in one transaction, so the earliest season row
  -- carries that time. To use a known time instead, replace this select with
  -- `select timestamptz '<apply time>' as applied_at`.
  select min(s.created_at) as applied_at from public.group_seasons as s
),
legacy as (
  select m.id, m.created_at, m.finished_at, private.has_played_set(m.sets) as played
  from public.matches as m
  cross join cutoff as c
  where m.created_at < c.applied_at
)
select c.applied_at as migration_applied_at,
  (select count(*) from legacy) as legacy_matches,
  (select count(*) from legacy where played) as legacy_with_played_set,
  (select count(*) from legacy where played and finished_at is null) as unfinished_with_played_set,
  coalesce(
    (select array_agg(id order by created_at, id) from legacy where played and finished_at is null),
    '{}'
  ) as unfinished_match_ids,
  c.applied_at is not null
    and not exists (select 1 from legacy where played and finished_at is null) as ok
from cutoff as c;
