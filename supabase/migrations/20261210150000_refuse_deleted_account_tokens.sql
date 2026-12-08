-- MAR-432: an access token stops working as soon as its account is deleted.
--
-- Deleting an account (MAR-409) ends its sessions and refresh tokens, but an
-- access token issued before that stays valid until it expires (up to 1 hour):
-- PostgREST only checks the signature and expiry. The Data API guard now also
-- checks that the token's user still exists, and answers 401 when it doesn't.
-- The MCP server counts every request through the Data API with the caller's
-- token (hit_mcp_rate_limit), so it sees the same refusal and answers 401 too.
-- That counter fails open, so while it is unreachable MCP still answers
-- initialize and tools/list (static metadata); every tool call is refused here.
--
-- Cost: one primary-key lookup in auth.users per signed-in request. Requests
-- without a user (anon, service_role) skip it.

-- Callers can't read auth.users, so this one check runs as its owner. It only
-- answers for the caller's own token and takes no arguments, so it can't be
-- used to ask about other accounts. Not in an exposed schema: no RPC.
create function mcp_private.caller_account_exists()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users as u
    where u.id = (select auth.uid()) and u.deleted_at is null
  );
$$;

revoke all on function mcp_private.caller_account_exists() from public, anon, authenticated, service_role;
grant execute on function mcp_private.caller_account_exists() to authenticated;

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
  -- Nested, not "and": SQL doesn't promise to evaluate the user check first,
  -- and anon may not call caller_account_exists.
  if (select auth.uid()) is not null then
    if not mcp_private.caller_account_exists() then
      raise sqlstate 'PGRST' using
        message = json_build_object(
          'code', 'ACCOUNT_DELETED',
          'message', 'The account this access token belongs to no longer exists')::text,
        detail = json_build_object('status', 401, 'headers', json_build_object(
          'WWW-Authenticate', 'Bearer error="invalid_token"'))::text;
    end if;
  end if;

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

notify pgrst, 'reload config';
