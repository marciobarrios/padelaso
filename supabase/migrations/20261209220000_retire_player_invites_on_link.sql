-- MAR-407: a personal invite (MAR-309) never links once its player has had an
-- account.
--
-- get_player_invite and join_group_by_player_invite skip a player that has
-- an account. But when the player was linked another way (for example from
-- «¿Quién eres?») and later unlinked, an older personal link for them started
-- linking again.
--
--   * A trigger marks every open invite for a player as used the moment the
--     player gets an account, by any path. used_by stays null: nobody used
--     the link.
--   * Invites already open for players that have an account are retired now.
--   * join_group_by_player_invite locks the group row and compares the token
--     with the group's live code, so a join racing a code regeneration can't
--     link with the old token.

create function private.retire_player_invites()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update private.player_invites
  set used_at = now()
  where player_id = new.id
    and used_at is null;
  return null;
end;
$$;

revoke all on function private.retire_player_invites() from public, anon, authenticated;

create trigger players_retire_player_invites
  after update of user_id on public.players
  for each row
  when (new.user_id is not null and new.user_id is distinct from old.user_id)
  execute function private.retire_player_invites();

update private.player_invites as invite
set used_at = now()
from public.players as player
where player.id = invite.player_id
  and player.user_id is not null
  and invite.used_at is null;

-- As in 20261207120000_player_invites.sql, except that it reads the group's
-- code under a share lock (regenerate_group_invite_code waits for this join,
-- or this join sees the new code) and needs the token's code to match it.
create or replace function public.join_group_by_player_invite(code text, token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  joined jsonb;
  joined_group_id uuid;
  live_code text;
  invite private.player_invites;
  linked_player_id uuid;
begin
  joined := public.join_group_by_code(code);
  if joined is null then
    return null;
  end if;
  joined_group_id := (joined ->> 'id')::uuid;

  select live_group.invite_code
  into live_code
  from public.groups as live_group
  where live_group.id = joined_group_id
  for share;

  -- Locks the token, so two people opening the same link can't both use it.
  select candidate.*
  into invite
  from private.player_invites as candidate
  where candidate.token = lower(btrim(join_group_by_player_invite.token))
    and candidate.group_id = joined_group_id
    and candidate.invite_code = live_code
    and candidate.used_at is null
    and length(join_group_by_player_invite.token) <= 64
  for update;

  if found and not exists (
    select 1
    from public.players as own_player
    where own_player.group_id = joined_group_id
      and own_player.user_id = request_user_id
  ) then
    update public.players
    set user_id = request_user_id
    where id = invite.player_id
      and group_id = joined_group_id
      and user_id is null
      and deleted_at is null
    returning id into linked_player_id;

    if linked_player_id is not null then
      update private.player_invites
      set used_at = now(), used_by = request_user_id
      where player_invites.token = invite.token;

      -- As linking from «¿Quién eres?» does: the profile points at the player.
      update public.profiles
      set player_id = linked_player_id
      where id = request_user_id;
    end if;
  end if;

  return joined || jsonb_build_object('linked_player_id', linked_player_id);
end;
$$;

notify pgrst, 'reload schema';
