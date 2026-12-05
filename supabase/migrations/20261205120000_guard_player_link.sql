-- MAR-380: a player's link to an account belongs to that account.
--
-- The update policy on players lets the member who created a player edit it
-- while someone else is linked to it, and a policy's `with check` can't see
-- the old row, so this trigger guards user_id instead. A client (the
-- authenticated role) may only link a player to its own account while no
-- account has it, or unlink its own account. Names and emojis stay editable
-- under the existing policy.
--
-- Server-side code runs as another role and is left alone: security definer
-- functions (delete_player_atomic clears user_id), the service role, and the
-- `on delete set null` from auth.users.
create or replace function private.guard_player_link()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.user_id is not distinct from old.user_id then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id is not null and new.user_id is distinct from (select auth.uid()) then
      raise exception 'A player can only be linked to your own account' using errcode = '42501';
    end if;
  elsif old.user_id is null then
    if new.user_id is distinct from (select auth.uid()) then
      raise exception 'A player can only be linked to your own account' using errcode = '42501';
    end if;
  elsif new.user_id is not null or old.user_id is distinct from (select auth.uid()) then
    raise exception 'Only the linked account can unlink this player' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_player_link() from public, anon, authenticated;

drop trigger if exists players_guard_link on public.players;
create trigger players_guard_link
  before insert or update of user_id on public.players
  for each row
  execute function private.guard_player_link();
