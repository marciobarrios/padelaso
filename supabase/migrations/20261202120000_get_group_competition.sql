-- Seasons, Elo and seasonal awards for MCP (MAR-245).
--
-- public.get_group_competition returns, for one group, what the web and
-- native apps read for seasons, Elo and awards, in one call:
--
--   * seasons: the get_group_seasons payload. Like that read, it first closes
--     any quarter that is due (idempotent), so every client sees the same
--     season statuses.
--   * ratingEvents, standings, awards: the rows of group_rating_events,
--     group_season_standings and group_season_awards, with the columns and
--     order @padelaso/data reads them in (getGroupElo,
--     getGroupSeasonStandings, getGroupSeasonAwards).
--
-- OAuth client tokens still can't read those tables or call
-- get_group_seasons directly (MAR-144); this function is their only path to
-- them. Like get_group_event_stats it is security definer and checks
-- auth.uid() and group membership itself. A group that doesn't exist and a
-- group the caller isn't in both return GROUP_NOT_FOUND, so the answer never
-- reveals that it exists. Apart from the season closure it only reads.

create function public.get_group_competition(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in to read seasons.');
  end if;

  if not exists (
    select 1 from public.group_members as member
    where member.group_id = p_group_id and member.user_id = v_user_id
  ) then
    return match_private.error('GROUP_NOT_FOUND', 'Group not found.');
  end if;

  return jsonb_build_object(
    'status', 'found',
    -- Closes what is due, then returns the seasons, as the apps' read does.
    'seasons', public.get_group_seasons(p_group_id),
    'ratingEvents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'match_id', e.match_id, 'player_id', e.player_id, 'sequence', e.sequence, 'team', e.team,
        'result', e.result, 'actual', e.actual, 'played_at', e.played_at, 'team_rating', e.team_rating,
        'opponent_rating', e.opponent_rating, 'expected', e.expected, 'k', e.k,
        'provisional', e.provisional, 'match_number', e.match_number,
        'rating_before', e.rating_before, 'rating_after', e.rating_after
      ) order by e.sequence, e.team, e.player_id)
      from public.group_rating_events as e
      where e.group_id = p_group_id
    ), '[]'::jsonb),
    'standings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'year', s.year, 'quarter', s.quarter, 'player_id', s.player_id, 'rank', s.rank,
        'matches', s.matches, 'wins', s.wins, 'draws', s.draws, 'losses', s.losses, 'points', s.points,
        'games_for', s.games_for, 'games_against', s.games_against
      ) order by s.year, s.quarter, s.rank, s.player_id)
      from public.group_season_standings as s
      where s.group_id = p_group_id
    ), '[]'::jsonb),
    'awards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'year', a.year, 'quarter', a.quarter, 'award', a.award, 'player_id', a.player_id,
        'week_start', a.week_start, 'evidence', a.evidence, 'granted_at', a.granted_at
      ) order by a.year, a.quarter, a.award, a.player_id, a.week_start)
      from public.group_season_awards as a
      where a.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

-- Security definer on purpose: OAuth tokens may not read the projection
-- tables or call get_group_seasons, and the membership check above replaces RLS.
revoke all on function public.get_group_competition(uuid) from public, anon, authenticated;
grant execute on function public.get_group_competition(uuid) to authenticated;

-- The Data API guard (MAR-144) allowlists OAuth token requests, so it must let
-- this RPC through. Unchanged otherwise.
create or replace function mcp_private.check_request()
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_method text := current_setting('request.method', true);
  -- PostgREST passes the path after the API prefix, e.g. "/matches".
  v_path text := trim(both '/' from coalesce(current_setting('request.path', true), ''));
begin
  if (select auth.jwt() ->> 'client_id') is null then
    return;
  end if;

  if v_method in ('GET', 'HEAD') and v_path in ('groups', 'players', 'matches') then
    return;
  end if;
  if v_method = 'POST' and v_path in (
    'rpc/create_match', 'rpc/hit_mcp_rate_limit', 'rpc/get_match_detail', 'rpc/add_match_events',
    'rpc/remove_match_event', 'rpc/update_match', 'rpc/get_group_event_stats', 'rpc/get_group_competition'
  ) then
    return;
  end if;

  raise sqlstate 'PGRST' using
    message = json_build_object(
      'code', 'OAUTH_CLIENT_FORBIDDEN',
      'message', 'OAuth client tokens can only make the requests the Padelaso MCP server needs')::text,
    detail = json_build_object('status', 403, 'headers', json_build_object())::text;
end;
$$;

notify pgrst, 'reload config';
