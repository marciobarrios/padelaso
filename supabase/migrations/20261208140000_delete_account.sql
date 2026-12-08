-- MAR-409: people delete their own account from Settings.
--
-- The server deletes the auth.users row with the Auth admin API, and the
-- foreign keys do most of the work: profile, preferences, memberships,
-- sessions, OAuth grants and score tokens (Watch, Shortcut) cascade; the
-- player linked to the account and the matches, events and groups it
-- created keep their rows with the account set to null.
--
-- Two things need deciding first, which this function does just before the
-- server deletes the user (product decisions on MAR-409, 8 Dec 2026):
--
--   * A group where the account is the only member is deleted, with its
--     matches and players: nobody else could reach them. Settings lists those
--     groups before the person confirms and sends the list back; if another
--     group would be deleted now (its last other member left meanwhile), the
--     function refuses and nothing changes, so they can confirm again.
--   * A group where the account is the only admin gets a new admin: the
--     member who has been in the group longest. Each handover is recorded in
--     account_private.group_admin_handovers so the new admin can be told
--     (MAR-423).
--
-- Only the server calls it, with the service role, for the user it has just
-- authenticated. It runs as the caller (security invoker): the service role
-- bypasses RLS, and no other role can execute it.

-- Its own schema, not private: the service role needs usage on it, and
-- private holds helpers it has no business calling.
create schema account_private;
revoke all on schema account_private from public;
grant usage on schema account_private to service_role;

create table account_private.group_admin_handovers (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  new_admin_id uuid not null references auth.users (id) on delete cascade,
  handed_over_at timestamptz not null default now()
);

comment on table account_private.group_admin_handovers is
  'Groups handed to a new admin because their only admin deleted their account (MAR-409). Read by the new-admin notice (MAR-423).';

create index group_admin_handovers_group_id_idx on account_private.group_admin_handovers (group_id);
create index group_admin_handovers_new_admin_id_idx on account_private.group_admin_handovers (new_admin_id);

alter table account_private.group_admin_handovers enable row level security;
revoke all on table account_private.group_admin_handovers from public, anon, authenticated;
grant select, insert on table account_private.group_admin_handovers to service_role;

-- Returns {"deleted_groups": [ids], "handed_over": [{"group_id", "new_admin_id"}]}.
-- Raises P0409 when it would delete a group not in p_confirmed_group_ids.
create function public.prepare_account_deletion(p_user_id uuid, p_confirmed_group_ids uuid[])
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_deleted uuid[];
  v_handed jsonb;
begin
  if p_user_id is null then
    raise exception 'A user id is required' using errcode = '22004';
  end if;

  -- Lock the account's groups' memberships, so a member joining or leaving
  -- meanwhile can't leave a group without an admin or delete a shared group.
  perform 1
  from public.group_members as gm
  where gm.group_id in (select own.group_id from public.group_members as own where own.user_id = p_user_id)
  order by gm.group_id, gm.user_id
  for update;

  select coalesce(pg_catalog.array_agg(own.group_id order by own.group_id), '{}')
  into v_deleted
  from public.group_members as own
  where own.user_id = p_user_id
    and not exists (
      select 1 from public.group_members as other
      where other.group_id = own.group_id and other.user_id <> p_user_id
    );

  if not v_deleted <@ coalesce(p_confirmed_group_ids, '{}') then
    raise exception 'The groups this account deletion would delete changed since they were confirmed'
      using errcode = 'P0409';
  end if;

  -- Matches and players don't cascade from their group. Match events, votes
  -- and receipts cascade from them; seasons, projections and invites from
  -- the group.
  delete from public.matches where group_id = any (v_deleted);
  delete from public.players where group_id = any (v_deleted);
  delete from public.groups where id = any (v_deleted);

  with orphaned as (
    select own.group_id
    from public.group_members as own
    where own.user_id = p_user_id
      and own.role = 'admin'
      and not exists (
        select 1 from public.group_members as other
        where other.group_id = own.group_id and other.user_id <> p_user_id and other.role = 'admin'
      )
  ),
  successor as (
    select distinct on (gm.group_id) gm.group_id, gm.user_id
    from public.group_members as gm
    join orphaned as o on o.group_id = gm.group_id
    where gm.user_id <> p_user_id
    order by gm.group_id, gm.joined_at, gm.user_id
  ),
  promoted as (
    update public.group_members as gm
    set role = 'admin'
    from successor as s
    where gm.group_id = s.group_id and gm.user_id = s.user_id
    returning gm.group_id, gm.user_id
  ),
  recorded as (
    insert into account_private.group_admin_handovers (group_id, new_admin_id)
    select p.group_id, p.user_id from promoted as p
    returning group_id, new_admin_id
  )
  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('group_id', r.group_id, 'new_admin_id', r.new_admin_id)
      order by r.group_id),
    '[]'::jsonb
  )
  into v_handed
  from recorded as r;

  return pg_catalog.jsonb_build_object('deleted_groups', pg_catalog.to_jsonb(v_deleted), 'handed_over', v_handed);
end;
$$;

comment on function public.prepare_account_deletion(uuid, uuid[]) is
  'MAR-409: run by the server right before deleting an account. Deletes the groups where it is the only member and hands groups where it is the only admin to the longest-standing member.';

revoke all on function public.prepare_account_deletion(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid, uuid[]) to service_role;
