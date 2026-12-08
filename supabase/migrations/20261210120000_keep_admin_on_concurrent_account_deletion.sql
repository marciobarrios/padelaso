-- MAR-431: a group keeps an admin when co-admins delete their accounts at
-- the same time.
--
-- prepare_account_deletion (MAR-409) hands a group over before Auth deletes
-- the account, in its own transaction. Two co-admins deleting their accounts
-- together each see the other as staying, so neither hands over, and the
-- group ends up with members and no admin.
--
-- This trigger checks again inside the Auth delete itself. When an account's
-- deletion removes the last admin of a group that still has members, the
-- longest-standing member becomes admin and the handover is recorded, as
-- prepare_account_deletion does. Concurrent deletions in the same group take
-- turns on a per-group advisory lock, so the second one sees the first one's
-- membership gone. It runs once per statement and takes every lock it needs
-- in group order before changing anything: the Auth delete already holds
-- row locks on the groups the account founded (created_by is set to null),
-- and waiting on those could deadlock two co-founders.
--
-- It acts only on an admin membership whose account no longer exists, which
-- is what deleting the account leaves behind. Someone leaving a group still
-- has an account, so leaving works as before.
--
-- Security definer: Auth deletes the account as supabase_auth_admin, and the
-- trigger fires as that role, which can't read or update group_members. The
-- function takes no input but the deleted rows, and nobody can call it.

create function private.keep_group_admin_after_account_deletion()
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
begin
  select coalesce(pg_catalog.array_agg(distinct o.group_id order by o.group_id), '{}')
  into v_groups
  from removed_members as o
  where o.role = 'admin'
    and not exists (select 1 from auth.users as u where u.id = o.user_id);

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
        insert into account_private.group_admin_handovers (group_id, new_admin_id)
        values (v_group, v_successor);
        exit;
      end if;
    end loop;
  end loop;

  return null;
end;
$$;

comment on function private.keep_group_admin_after_account_deletion() is
  'MAR-431: when deleting an account removes the last admin of a group with members, makes the longest-standing member admin.';

revoke all on function private.keep_group_admin_after_account_deletion() from public, anon, authenticated;

create trigger keep_group_admin_after_account_deletion
  after delete on public.group_members
  referencing old table as removed_members
  for each statement
  execute function private.keep_group_admin_after_account_deletion();
