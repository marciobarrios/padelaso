-- MAR-662: a vote cast while the match's teams are being corrected can't stay
-- in the match for, or by, a replaced player.
--
-- The vote policies (MAR-615) read the teams without locking the match, and a
-- correction's cleanup (MAR-646) sees only committed votes. When the two
-- overlapped, the vote passed the check against the old teams and was saved
-- just after the cleanup.
--
-- A vote now takes a share lock on its match, then checks its players again:
--   * correction first: the vote waits for it, and the check sees the new
--     teams. The policy can't do this alone: its snapshot is the statement's,
--     from before the wait.
--   * vote first: the correction waits for it, and its cleanup sees the vote.
-- Votes don't block each other. While the score is being saved a vote waits,
-- and is then accepted.
--
-- Lock order: match, then vote, as a correction takes them. The apps cast and
-- change votes with an upsert, whose before insert trigger runs before it
-- locks an existing vote. A plain update through the API locks the vote first,
-- so against a correction that removes that same vote Postgres may have to
-- cancel one of the two as a deadlock. No app sends one.
--
-- Security invoker: the lock needs the caller to be allowed to update the
-- match, and every member of its group is. A match the caller can't see isn't
-- found here, and the policies refuse the vote. As in guard_match_players,
-- server-side code runs as another role and keeps its own checks.
--
-- No policy, grant, existing function or row changes.
--
-- Rollback: drop the trigger, then the function.

create function private.guard_vote_players()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_players uuid[];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  select m.team1 || m.team2
  into v_players
  from public.matches as m
  where m.id = new.match_id
  for share;

  if found and not (array[new.voter_player_id, new.voted_for_player_id] <@ v_players) then
    raise exception 'The player is not part of this match' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_vote_players() from public, anon, authenticated;

create trigger match_votes_guard_players
  before insert or update of match_id, voter_player_id, voted_for_player_id on public.match_votes
  for each row
  execute function private.guard_vote_players();
