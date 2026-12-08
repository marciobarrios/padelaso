-- Each player's latest Elo rating before a date (MAR-266).
--
-- The web match wizard suggests balanced pairs from the ratings as they stood
-- before the match. It used to download the group's whole rating history
-- (public.group_rating_events, four rows per match) and keep the last row per
-- player. This returns only that row: the player's rating after their latest
-- eligible match dated before p_before, their eligible match count and that
-- match's id, like ratingsBefore in packages/domain/src/elo.ts.
--
-- Security invoker: the "Rating events viewable by group members" policy
-- still decides what the caller sees, so a group the caller isn't in returns
-- no rows. OAuth client tokens can't call it (the MAR-144 request guard
-- doesn't allow this path). It only reads.

create function public.get_group_ratings_before(p_group_id uuid, p_before timestamptz)
returns table (player_id uuid, rating double precision, matches integer, last_match_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (e.player_id) e.player_id, e.rating_after, e.match_number, e.match_id
  from public.group_rating_events as e
  where e.group_id = p_group_id and e.played_at < p_before
  order by e.player_id, e.sequence desc;
$$;

revoke all on function public.get_group_ratings_before(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.get_group_ratings_before(uuid, timestamptz) to authenticated;
