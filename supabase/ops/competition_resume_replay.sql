-- ============================================================
-- Resume the competition replay (MAR-333 rollback, runbook step 3). Writes.
-- ============================================================
-- Re-creates the four triggers dropped by competition_pause_replay.sql, as
-- 20261201120000_replay_projections_on_match_mutation.sql defines them (the
-- functions were kept and are the current ones). Safe to run when they
-- already exist. Then run competition_backfill.sql: matches changed during
-- the pause are not in the projections yet.
--
-- One statement (a DO block, one transaction), so it runs on any connection:
--
--   pnpm exec supabase db query --linked -f supabase/ops/competition_resume_replay.sql
-- ------------------------------------------------------------
do $$
begin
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

  drop trigger if exists groups_replay_projections_timezone on public.groups;
  create trigger groups_replay_projections_timezone
    after update of timezone on public.groups
    for each row
    when (old.timezone is distinct from new.timezone)
    execute function private.replay_projections_after_timezone_change();
end;
$$;
