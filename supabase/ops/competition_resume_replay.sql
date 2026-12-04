-- ============================================================
-- Resume the competition replay (MAR-333 rollback, runbook step 3). Writes.
-- ============================================================
-- Re-creates the four triggers dropped by competition_pause_replay.sql, as
-- 20261201120000_replay_projections_on_match_mutation.sql defines them (the
-- functions were kept and are the current ones), then replays every group
-- (as competition_backfill.sql does) to catch up with the matches changed
-- during the pause. All in one transaction that holds matches locked against
-- writes, so no match recorded meanwhile can trigger a replay that would
-- attribute the paused edits to it: they are recorded as cause = 'refresh'.
-- Safe to run when the triggers already exist. Recording waits (briefly)
-- until it commits.
--
-- Lock order: the first statement takes the ACCESS EXCLUSIVE locks the
-- trigger drops need, up front, so resume waits for a match write already in
-- progress instead of holding a weaker lock that write then waits on. A
-- write caught between its own matches lock and its groups foreign key check
-- can still deadlock with it; Postgres then aborts one of the two. If resume
-- fails with "deadlock detected", nothing was changed (one transaction): run
-- it again.
--
-- One statement (a DO block), so it runs on any connection:
--
--   pnpm exec supabase db query --linked -f supabase/ops/competition_resume_replay.sql
-- ------------------------------------------------------------
do $$
begin
  lock table public.groups, public.matches in access exclusive mode;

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

  perform public.refresh_group_projections(g.id) from public.groups as g order by g.id;
end;
$$;
