-- MAR-664: live matches finish themselves.
--
-- A live match counts for the season and Elo only once finished_at is set,
-- and until now only «Terminar partido» set it. On 17 December 2026 a group
-- scored four matches from the Watch, nobody finished them, and none counted.
--
-- Two rules now finish a live match without anyone pressing the button:
--
-- 1. Starting the next live match. A new live match finishes every live
--    match of the same group that started no later and shares a player with
--    it: a player can't be on two courts at once. Matches on another court
--    with other players stay live. The finished time is the new match's date.
--    Recording an already finished match leaves live matches to rule 2.
--    A Watch score token still pointing at a finished match is detached.
-- 2. Two hours without a score change. Every 10 minutes, pg_cron finishes
--    each live match whose score last changed (or, never scored, that was
--    created) more than two hours ago, at that last change, and detaches any
--    Watch score token still pointing at it.
--
-- matches.score_changed_at records the last score change. Only the trigger
-- writes it: null on insert, now() when sets change, otherwise unchanged.
--
-- Security: rule 1's trigger function is security definer on purpose. A
-- member may update their group's matches but only their own score tokens,
-- and the Watch scoring the finished match is often someone else's. It runs
-- only after an insert the caller was allowed to make, and touches only live
-- matches of that match's group and the tokens pointing at the ones it
-- finished. The score stamp is security invoker; the cron job runs as
-- postgres. No policy, grant, or existing function changes.
--
-- Existing rows: the column starts null everywhere. The first cron run
-- finishes the live matches that are already more than two hours old.
--
-- Rollback: select cron.unschedule('finish-idle-live-matches'); drop the two
-- triggers, the three functions and the column. Matches finished by these
-- rules stay finished.

create extension if not exists pg_cron with schema pg_catalog;

alter table public.matches add column score_changed_at timestamptz;

comment on column public.matches.score_changed_at is
  'When the score (sets) last changed. Null until then. Written only by a trigger; '
  'a live match left this long finishes itself (MAR-664).';

create function private.stamp_match_score_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.score_changed_at := null;
  elsif new.sets is distinct from old.sets then
    new.score_changed_at := pg_catalog.now();
  else
    new.score_changed_at := old.score_changed_at;
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_match_score_change() from public, anon, authenticated;

create trigger matches_stamp_score_change
  before insert or update on public.matches
  for each row execute function private.stamp_match_score_change();

create function private.finish_live_matches_of_next_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  with finished as (
    update public.matches as m
    set finished_at = new.date
    where m.group_id = new.group_id
      and m.id <> new.id
      and m.finished_at is null
      and m.date <= new.date
      and (m.team1 || m.team2) operator(pg_catalog.&&) (new.team1 || new.team2)
    returning m.id
  )
  -- Whoever was scoring the finished match from a Watch stops scoring it,
  -- also when someone else started the next match.
  update public.score_tokens as t
  set current_match_id = null
  where t.current_match_id in (select id from finished);
  return null;
end;
$$;

revoke all on function private.finish_live_matches_of_next_match() from public, anon, authenticated;

create trigger matches_finish_live_matches_of_next_match
  after insert on public.matches
  for each row
  when (new.finished_at is null)
  execute function private.finish_live_matches_of_next_match();

create function private.finish_idle_live_matches()
returns integer
language sql
security invoker
set search_path = ''
as $$
  with finished as (
    update public.matches as m
    set finished_at = coalesce(m.score_changed_at, m.created_at)
    where m.finished_at is null
      and coalesce(m.score_changed_at, m.created_at) < pg_catalog.now() - interval '2 hours'
    returning m.id
  ),
  -- As finish_match does: a Watch still pointing at the match stops scoring
  -- it, so a later tap can't change a match that already counts.
  detached as (
    update public.score_tokens as t
    set current_match_id = null
    where t.current_match_id in (select id from finished)
  )
  select count(*)::integer from finished;
$$;

revoke all on function private.finish_idle_live_matches() from public, anon, authenticated;

select cron.schedule(
  'finish-idle-live-matches',
  '*/10 * * * *',
  'select private.finish_idle_live_matches()'
);
