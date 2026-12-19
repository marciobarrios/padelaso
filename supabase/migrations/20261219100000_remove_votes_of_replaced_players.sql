-- MAR-646: when a match's teams change, the votes by or for a player who is
-- no longer in it are removed.
--
-- MAR-615 checks a vote when it is cast or changed. Correcting the teams
-- afterwards left a replaced player's votes in the match, and they still
-- counted for its MVP and the stats.
--
-- A trigger, so it covers every writer of the teams: update_match (the phone
-- and the assistant), direct updates and server-side code. Votes between
-- players who stay are kept, also when they only change pairs.
--
-- Security definer on purpose: a voter may delete only their own votes, and
-- whoever corrects the teams is usually someone else. It runs only after an
-- update of the match that the caller was allowed to make, and deletes only
-- that match's votes.
--
-- Existing votes: this changes no rows. No policy, grant on a table, or
-- existing function changes.
--
-- Rollback: drop the trigger, then the function. Removed votes don't return.

create function private.remove_votes_of_replaced_players()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.match_votes as vote
  where vote.match_id = new.id
    and not (
      array[vote.voter_player_id, vote.voted_for_player_id] <@ (new.team1 || new.team2)
    );
  return null;
end;
$$;

revoke all on function private.remove_votes_of_replaced_players() from public, anon, authenticated;

-- Triggers fire in name order, and this one must come after
-- native_match_updated: that locks the match's native_private.match_state row
-- before the votes, the order delete_player_atomic takes them in (events, then
-- votes). The other way round, the two could deadlock.
create trigger remove_votes_of_replaced_players
  after update on public.matches
  for each row
  when (old.team1 is distinct from new.team1 or old.team2 is distinct from new.team2)
  execute function private.remove_votes_of_replaced_players();
