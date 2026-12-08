-- ============================================================
-- When a finished match's result was last corrected (MAR-269)
-- ============================================================
-- The match page shows «Corregido el <fecha>» next to its points and Elo
-- table once a finished match's teams, score or date were edited
-- (plans/seasons-elo-ux.md §4.12). Nothing recorded that time, so:
--
--   * public.matches.results_corrected_at: null until the first correction,
--     then the time of the latest one.
--   * A before insert or update row trigger owns the column: an insert always
--     starts at null, and an update sets it to now() only when the match was
--     already finished before the update and its teams, sets or date change.
--     Live scoring (finished_at still null) and finishing a live match are
--     not corrections; any other update keeps the old value, so clients
--     cannot write the column themselves.
--
-- Additive: a nullable column and a security invoker trigger function. Code
-- that doesn't read the column is unaffected. Existing matches start at null:
-- earlier corrections were never recorded.
-- Rollback: drop the trigger, the function and the column.
-- ------------------------------------------------------------

alter table public.matches add column if not exists results_corrected_at timestamptz;

comment on column public.matches.results_corrected_at is
  'When the teams, score or date of the finished match were last edited; null if never. Set only by the matches_stamp_results_correction trigger (MAR-269).';

create or replace function private.stamp_match_results_correction()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.results_corrected_at := null;
  elsif old.finished_at is not null
    and (new.team1, new.team2, new.sets, new.date)
      is distinct from (old.team1, old.team2, old.sets, old.date) then
    new.results_corrected_at := pg_catalog.now();
  else
    new.results_corrected_at := old.results_corrected_at;
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_match_results_correction() from public, anon, authenticated;

drop trigger if exists matches_stamp_results_correction on public.matches;
create trigger matches_stamp_results_correction
  before insert or update on public.matches
  for each row execute function private.stamp_match_results_correction();
