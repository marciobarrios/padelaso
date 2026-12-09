-- MAR-396: group admins change members' roles and remove members, and a
-- group always keeps an admin.
--
--   * set_group_member_role(group, user, role): an admin makes a member an
--     admin, or an admin a plain member.
--   * remove_group_member(group, user): an admin takes a member out of the
--     group. Only the membership goes: their players, matches and stats stay,
--     and they can come back with the invite code.
--   * Neither leaves a group without an admin: demoting or removing its last
--     admin fails with SQLSTATE PA001.
--   * When a group's last admin leaves and members remain, the member who has
--     been in the group longest becomes admin, as when an admin deletes their
--     account (MAR-409, MAR-431).
--   * Someone joining a group with no admin (its last member left) joins as
--     its admin.
--
-- Everyone else gets 42501: plain members, non-members, signed-out callers.
-- group_members still has no insert or update grant and its delete policy
-- still covers only the caller's own membership, so these functions are the
-- only way to change someone else's membership.
--
-- Security definer: RLS lets nobody update group_members or delete another
-- member's row. Each function checks the caller itself, takes fixed roles,
-- and runs with an empty search path.
--
-- Concurrency: both functions lock all of the group's membership rows, in
-- user order, before deciding. Two admins demoting each other at once take
-- turns, and the second finds they're no longer admin. A member leaving
-- meanwhile holds their row, so the decision waits for them.

-- Shared by both functions: checks the caller is an admin of the group, locks
-- the group's memberships and checks again, then returns the target's role
-- (null when they don't belong). Raises when the change would leave no admin
-- and losing_admin is set. Not callable by anyone but its owner.
create function private.lock_member_change(target_group_id uuid, target_user_id uuid, losing_admin boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_target_role text;
begin
  if v_caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  -- Checked before taking any lock, so outsiders can't hold up a group.
  if target_group_id not in (select private.user_admin_group_ids(v_caller)) then
    raise exception 'Only group admins can change members' using errcode = '42501';
  end if;

  perform 1 from public.group_members as gm
  where gm.group_id = target_group_id
  order by gm.user_id
  for update;

  -- Again under the lock: another admin may have demoted the caller meanwhile.
  if not exists (
    select 1 from public.group_members as gm
    where gm.group_id = target_group_id and gm.user_id = v_caller and gm.role = 'admin'
  ) then
    raise exception 'Only group admins can change members' using errcode = '42501';
  end if;

  select gm.role into v_target_role
  from public.group_members as gm
  where gm.group_id = target_group_id and gm.user_id = target_user_id;

  if losing_admin and v_target_role = 'admin' and not exists (
    select 1 from public.group_members as gm
    where gm.group_id = target_group_id and gm.user_id <> target_user_id and gm.role = 'admin'
  ) then
    raise exception 'A group needs at least one admin' using errcode = 'PA001';
  end if;

  return v_target_role;
end;
$$;

revoke all on function private.lock_member_change(uuid, uuid, boolean) from public, anon, authenticated;

create function public.set_group_member_role(target_group_id uuid, target_user_id uuid, new_role text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target_role text;
begin
  -- Callers who aren't admins get 42501 whatever role they send.
  v_target_role := private.lock_member_change(target_group_id, target_user_id, new_role = 'member');
  if new_role is null or new_role not in ('admin', 'member') then
    raise exception 'A member''s role is admin or member' using errcode = '22023';
  end if;
  if v_target_role is null then
    raise exception 'Not a member of this group' using errcode = 'P0002';
  end if;

  -- Any role but admin is a plain member.
  if (v_target_role = 'admin') <> (new_role = 'admin') then
    update public.group_members as gm
    set role = new_role
    where gm.group_id = target_group_id and gm.user_id = target_user_id;
  end if;
end;
$$;

comment on function public.set_group_member_role(uuid, uuid, text) is
  'MAR-396: an admin makes a member admin or an admin a plain member. 42501 for anyone but an admin, PA001 for the last admin.';

revoke all on function public.set_group_member_role(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_group_member_role(uuid, uuid, text) to authenticated;

create function public.remove_group_member(target_group_id uuid, target_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Someone already gone has no row to delete: removing twice is fine.
  perform private.lock_member_change(target_group_id, target_user_id, true);
  delete from public.group_members as gm
  where gm.group_id = target_group_id and gm.user_id = target_user_id;
end;
$$;

comment on function public.remove_group_member(uuid, uuid) is
  'MAR-396: an admin removes a member from the group; their players, matches and stats stay. 42501 for anyone but an admin, PA001 for the last admin.';

revoke all on function public.remove_group_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

-- The MAR-431 trigger handed a group over only when its last admin's account
-- was deleted. It now also does when the last admin leaves. Only an account
-- deletion is recorded in group_admin_handovers: its notice (MAR-423) says
-- the admin deleted their account.
create or replace function private.keep_group_admin_after_account_deletion()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_groups uuid[];
  v_group uuid;
  v_successor uuid;
  v_account_deleted boolean;
begin
  select coalesce(pg_catalog.array_agg(distinct o.group_id order by o.group_id), '{}')
  into v_groups
  from removed_members as o
  where o.role = 'admin';

  foreach v_group in array v_groups loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('keep_group_admin:' || v_group::text, 0));
  end loop;

  foreach v_group in array v_groups loop
    -- Skip a group that is going (its deletion cascades here too) or that
    -- still has an admin.
    continue when not exists (select 1 from public.groups as g where g.id = v_group);
    continue when exists (
      select 1 from public.group_members as gm where gm.group_id = v_group and gm.role = 'admin'
    );

    v_account_deleted := exists (
      select 1 from removed_members as o
      where o.group_id = v_group
        and o.role = 'admin'
        and not exists (select 1 from auth.users as u where u.id = o.user_id)
    );

    -- If the member picked leaves meanwhile, the update finds no row: pick again.
    loop
      select gm.user_id
      into v_successor
      from public.group_members as gm
      where gm.group_id = v_group
      order by gm.joined_at, gm.user_id
      limit 1;

      exit when v_successor is null;

      update public.group_members as gm
      set role = 'admin'
      where gm.group_id = v_group and gm.user_id = v_successor;

      if found then
        if v_account_deleted then
          insert into account_private.group_admin_handovers (group_id, new_admin_id)
          values (v_group, v_successor);
        end if;
        exit;
      end if;
    end loop;
  end loop;

  return null;
end;
$$;

comment on function private.keep_group_admin_after_account_deletion() is
  'MAR-431, MAR-396: when the last admin of a group with members leaves or deletes their account, makes the longest-standing member admin.';

-- A group whose last member left keeps existing, and its invite code still
-- works: whoever joins it next becomes its admin. Every way in (create_group,
-- the invite joins) inserts here. It runs after the insert, so a join that
-- finds the membership already there (on conflict do nothing) takes no lock.
-- It takes the handover trigger's lock, so a join and a last admin leaving at
-- the same time can't both miss each other; the leave can't see the
-- uncommitted new row, so it never waits on it.
create function private.admin_joins_adminless_group()
returns trigger
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if new.role is distinct from 'admin' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('keep_group_admin:' || new.group_id::text, 0));
    if not exists (
      select 1 from public.group_members as gm where gm.group_id = new.group_id and gm.role = 'admin'
    ) then
      update public.group_members as gm
      set role = 'admin'
      where gm.group_id = new.group_id and gm.user_id = new.user_id;
    end if;
  end if;
  return null;
end;
$$;

comment on function private.admin_joins_adminless_group() is
  'MAR-396: someone joining a group that has no admin joins as its admin.';

revoke all on function private.admin_joins_adminless_group() from public, anon, authenticated;

create trigger admin_joins_adminless_group
  after insert on public.group_members
  for each row
  execute function private.admin_joins_adminless_group();
