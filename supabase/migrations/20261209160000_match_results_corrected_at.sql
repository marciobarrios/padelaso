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
--     starts at null, and an update sets it to now() only when the match
--     already counted before the update (or was corrected before) and its
--     teams, sets or date change. Live scoring, finishing a live match, and
--     entering the first score of a match finished at 0-0 are not
--     corrections; any other update keeps the old value, so clients cannot
--     write the column themselves.
--   * "Counted" is private.match_is_season_eligible, inlined: the trigger
--     runs as the editing user, who cannot execute private functions.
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
  elsif (new.team1, new.team2, new.sets, new.date)
      is distinct from (old.team1, old.team2, old.sets, old.date)
    and (
      old.results_corrected_at is not null
      -- private.match_is_season_eligible(old.finished_at, old.team1, old.team2, old.sets)
      or (
        old.finished_at is not null
        and coalesce(pg_catalog.cardinality(old.team1), 0) = 2
        and coalesce(pg_catalog.cardinality(old.team2), 0) = 2
        and (
          select count(distinct player) = 4 and count(player) = 4
          from pg_catalog.unnest(old.team1 || old.team2) as player
        )
        and case
          when pg_catalog.jsonb_typeof(old.sets) <> 'array' then false
          else exists (
            select 1
            from pg_catalog.jsonb_array_elements(old.sets) as item(value)
            where pg_catalog.jsonb_typeof(item.value) = 'object'
              and pg_catalog.jsonb_typeof(item.value -> 'team1Score') = 'number'
              and pg_catalog.jsonb_typeof(item.value -> 'team2Score') = 'number'
              and (item.value ->> 'team1Score')::numeric + (item.value ->> 'team2Score')::numeric > 0
          )
        end
      )
    ) then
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
