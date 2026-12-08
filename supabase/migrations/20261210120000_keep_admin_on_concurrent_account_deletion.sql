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
-- prepare_account_deletion does. A lock on the group row makes concurrent
-- deletions in the same group take turns, so the second one sees the first
-- one's membership gone.
--
-- It acts only on an admin membership whose account no longer exists, which
-- is what deleting the account leaves behind. Someone leaving a group still
-- has an account, so leaving works as before.
--
-- Security definer: Auth deletes the account as supabase_auth_admin, and the
-- trigger fires as that role, which can't read or update group_members. The
-- function takes no input but the deleted row, and nobody can call it.

create function private.keep_group_admin_after_account_deletion()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_successor uuid;
begin
  if exists (select 1 from auth.users as u where u.id = old.user_id) then
    return old;
  end if;

  -- Concurrent deletions in this group wait here for each other. Not found:
  -- the whole group is going (its deletion cascades here too).
  perform 1 from public.groups as g where g.id = old.group_id for no key update;
  if not found then
    return old;
  end if;

  if exists (select 1 from public.group_members as gm where gm.group_id = old.group_id and gm.role = 'admin') then
    return old;
  end if;

  select gm.user_id
  into v_successor
  from public.group_members as gm
  where gm.group_id = old.group_id
  order by gm.joined_at, gm.user_id
  limit 1;

  if v_successor is null then
    return old;
  end if;

  update public.group_members as gm
  set role = 'admin'
  where gm.group_id = old.group_id and gm.user_id = v_successor;

  insert into account_private.group_admin_handovers (group_id, new_admin_id)
  values (old.group_id, v_successor);

  return old;
end;
$$;

comment on function private.keep_group_admin_after_account_deletion() is
  'MAR-431: when deleting an account removes the last admin of a group with members, makes the longest-standing member admin.';

revoke all on function private.keep_group_admin_after_account_deletion() from public, anon, authenticated;

create trigger keep_group_admin_after_account_deletion
  after delete on public.group_members
  for each row
  when (old.role = 'admin')
  execute function private.keep_group_admin_after_account_deletion();
