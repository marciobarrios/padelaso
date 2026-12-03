-- MAR-323: the assistant tools (MCP) answer in the user's saved language.
--
-- MAR-317 kept OAuth client tokens away from public.user_preferences, like
-- every table the MCP server doesn't read (MAR-144). The tools now read the
-- caller's own setting, so OAuth tokens may read it: GET /user_preferences
-- joins the Data API guard's allowlist, and the restrictive policy now covers
-- writes only. RLS still returns only the caller's own row, and OAuth tokens
-- still can't create or change a setting. OAuth tokens read every column of
-- this table: a new column here is visible to assistant clients.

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

  if v_method in ('GET', 'HEAD') and v_path in ('groups', 'players', 'matches', 'user_preferences') then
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

drop policy "OAuth clients have no access" on public.user_preferences;

create policy "OAuth clients cannot create preferences"
  on public.user_preferences as restrictive for insert
  to authenticated
  with check ((select auth.jwt() ->> 'client_id') is null);

create policy "OAuth clients cannot change preferences"
  on public.user_preferences as restrictive for update
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- Signed-in callers have no delete grant; this keeps OAuth tokens out if one
-- is ever added.
create policy "OAuth clients cannot delete preferences"
  on public.user_preferences as restrictive for delete
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null);

notify pgrst, 'reload config';
