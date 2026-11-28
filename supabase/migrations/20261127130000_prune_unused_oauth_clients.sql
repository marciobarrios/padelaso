-- Prune unused OAuth clients left behind by dynamic client registration.
--
-- Claude and Cursor send two POST /oauth/clients/register requests a few
-- seconds apart when a user connects the MCP server, and keep only the second
-- client. Supabase creates a row for each, so every connection leaves one
-- orphaned client in the dashboard's OAuth Apps list.
--
-- Once a month, soft-delete only that abandoned twin: a dynamic client over a
-- day old with no authorization, consent or session, where a client with the
-- same name and redirect URIs was registered within 10 minutes after it and
-- that later client has a consent or a session (the connection went through
-- on the twin). Connections that were never completed, and single
-- registrations, are left alone, because the MCP client may still hold their
-- client_id and reuse it on a retry. Setting deleted_at is what the dashboard
-- and the admin API do when you delete a client by hand. Manually registered
-- clients are never touched.

create extension if not exists pg_cron with schema pg_catalog;

create function mcp_private.prune_unused_oauth_clients()
returns integer
language sql
security invoker
set search_path = ''
as $$
  with pruned as (
    update auth.oauth_clients c
    set deleted_at = now(), updated_at = now()
    where c.registration_type = 'dynamic'
      and c.deleted_at is null
      and c.created_at < now() - interval '1 day'
      and not exists (select 1 from auth.oauth_authorizations a where a.client_id = c.id)
      and not exists (select 1 from auth.oauth_consents k where k.client_id = c.id)
      and not exists (select 1 from auth.sessions s where s.oauth_client_id = c.id)
      and exists (
        select 1
        from auth.oauth_clients twin
        where twin.id <> c.id
          and twin.registration_type = 'dynamic'
          and twin.client_name is not distinct from c.client_name
          and twin.redirect_uris = c.redirect_uris
          and twin.created_at > c.created_at
          and twin.created_at <= c.created_at + interval '10 minutes'
          and (
            exists (select 1 from auth.oauth_consents k where k.client_id = twin.id)
            or exists (select 1 from auth.sessions s where s.oauth_client_id = twin.id)
          )
      )
    returning 1
  )
  select count(*)::integer from pruned;
$$;

comment on function mcp_private.prune_unused_oauth_clients() is
  'Soft-deletes unused dynamic OAuth clients older than a day whose twin (same name and redirect URIs, registered up to 10 minutes later) has a consent or session. Run monthly by pg_cron.';

-- mcp_private is usable by the API roles (see lock_down_oauth_client_tokens),
-- so keep this function to the cron job's owner only.
revoke all on function mcp_private.prune_unused_oauth_clients() from public, anon, authenticated, service_role;

-- 04:00 UTC on the 1st of every month. Scheduling by name replaces any
-- existing job with the same name.
select cron.schedule(
  'prune-unused-oauth-clients',
  '0 4 1 * *',
  'select mcp_private.prune_unused_oauth_clients()'
);
