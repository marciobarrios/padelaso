-- MAR-615: only the players of a match can vote in it, and only for one of
-- its players.
--
-- The apps already offer voting only to the match's four players, for one of
-- those four. The policies checked less: an insert needed the caller's own
-- player and a match of one of their groups, and an update only the caller's
-- own player. So a group member who didn't play could vote through the API,
-- and anyone could vote for a player who wasn't in the match.
--
-- Now an inserted or updated vote needs all of:
--   * the voter is the caller's own linked player (as before),
--   * the match is in one of the caller's groups (as before for inserts),
--   * the voter and the voted-for player are both in team1 or team2.
--
-- Existing votes: this changes no rows. Production had none that break the
-- rule when this was written (0 of 17, 2026-12-18). One that did would keep
-- counting; its voter could still take it back (the delete policy is
-- unchanged) but not change it to another invalid vote.
--
-- The service role bypasses RLS, as before.
--
-- Rollback: alter both policies back to the checks in 20260406000000 and
-- 20260407000000, with private.user_group_ids.

alter policy "Linked players can cast votes"
  on public.match_votes
  with check (
    voter_player_id in (
      select id from public.players where user_id = (select auth.uid())
    )
    and exists (
      select 1
      from public.matches as m
      where m.id = match_votes.match_id
        and m.group_id in (select private.user_group_ids((select auth.uid())))
        and match_votes.voter_player_id = any(m.team1 || m.team2)
        and match_votes.voted_for_player_id = any(m.team1 || m.team2)
    )
  );

alter policy "Voters can update own votes"
  on public.match_votes
  with check (
    voter_player_id in (
      select id from public.players where user_id = (select auth.uid())
    )
    and exists (
      select 1
      from public.matches as m
      where m.id = match_votes.match_id
        and m.group_id in (select private.user_group_ids((select auth.uid())))
        and match_votes.voter_player_id = any(m.team1 || m.team2)
        and match_votes.voted_for_player_id = any(m.team1 || m.team2)
    )
  );
