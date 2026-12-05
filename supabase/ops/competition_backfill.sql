-- ============================================================
-- Competition backfill (MAR-333). Writes.
-- ============================================================
-- Replays every group's full match history into the stored projections (Elo
-- rating events, season standings, awards), oldest group id first. Each group
-- is replayed under its own lock, exactly as a match write replays it, so it is
-- safe to run while people record matches, and safe to run again: a group
-- already in sync is rewritten with the same rows and gets no correction
-- record. It never writes to matches, players or groups.
--
-- One statement, so it runs on any connection (one transaction):
--
--   pnpm exec supabase db query --linked -o table -f supabase/ops/competition_backfill.sql
--
-- Run competition_reconciliation.sql before (save its output) and after.
-- Runbook: plans/competition-runbook.md, "Enable for every group".
-- ------------------------------------------------------------
select g.id as group_id, public.refresh_group_projections(g.id) as result
from public.groups as g
order by g.id;
