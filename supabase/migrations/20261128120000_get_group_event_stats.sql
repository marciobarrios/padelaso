-- Event and MVP stats for MCP (MAR-206).
--
-- public.get_group_event_stats returns what event leaderboards, event records
-- and MVP rankings need for one group, and nothing more:
--
--   * events: match, player and type,
--   * votes: match, vote type and the player voted for, never who voted.
--
-- OAuth client tokens still can't read public.match_events or
-- public.match_votes directly (MAR-144); this function is their only path to
-- the group's events and votes. Like get_match_detail it is security definer
-- and checks auth.uid() and group membership itself. A group that doesn't
-- exist and a group the caller isn't in both return GROUP_NOT_FOUND, so the
-- answer never reveals that it exists. It only reads.

create function public.get_group_event_stats(p_group_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in to read stats.');
  end if;

  if not exists (
    select 1 from public.group_members as member
    where member.group_id = p_group_id and member.user_id = v_user_id
  ) then
    return match_private.error('GROUP_NOT_FOUND', 'Group not found.');
  end if;

  return jsonb_build_object(
    'status', 'found',
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'matchId', e.match_id, 'playerId', e.player_id, 'type', e.type
      ) order by e.created_at, e.id)
      from public.match_events as e
      join public.matches as m on m.id = e.match_id
      where m.group_id = p_group_id
    ), '[]'::jsonb),
    -- Ordered by what is returned, so the order says nothing about when anyone voted.
    'votes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'matchId', v.match_id, 'voteType', v.vote_type, 'votedForPlayerId', v.voted_for_player_id
      ) order by v.match_id, v.vote_type, v.voted_for_player_id)
      from public.match_votes as v
      join public.matches as m on m.id = v.match_id
      where m.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

-- Security definer on purpose: OAuth tokens may not read match_events or
-- match_votes, and the membership check above replaces RLS.
revoke all on function public.get_group_event_stats(uuid) from public, anon, authenticated;
grant execute on function public.get_group_event_stats(uuid) to authenticated;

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
    'rpc/remove_match_event', 'rpc/update_match', 'rpc/get_group_event_stats'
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
