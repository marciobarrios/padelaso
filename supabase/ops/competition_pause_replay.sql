-- ============================================================
-- Pause the competition replay (MAR-333 rollback, runbook step 3). Writes.
-- ============================================================
-- Drops the four triggers that replay a group's projections when its matches
-- or timezone change, and keeps their functions. Match recording keeps
-- working; the projections stop following changes until
-- competition_resume_replay.sql. Nothing is deleted from any table.
--
-- One statement (a DO block, one transaction), so it runs on any connection:
--
--   pnpm exec supabase db query --linked -f supabase/ops/competition_pause_replay.sql
-- ------------------------------------------------------------
do $$
begin
  drop trigger if exists matches_replay_projections_insert on public.matches;
  drop trigger if exists matches_replay_projections_update on public.matches;
  drop trigger if exists matches_replay_projections_delete on public.matches;
  drop trigger if exists groups_replay_projections_timezone on public.groups;
end;
$$;
