-- MAR-541: a new group's creator gets their player in the same step.
--
-- create_group leaves the creator without a player, so their matches count for
-- nobody until they link one. This makes the group and the player linked to the
-- caller in one transaction: both exist or neither does. The apps keep calling
-- create_group when the creator leaves their player for later.
--
-- Security invoker: the player and the profile are written as the caller, under
-- the policies and the link guard (MAR-380) every player save already follows.
create function public.create_group_with_player(
  group_name text,
  group_emoji text,
  group_timezone text,
  group_creation_key text,
  player_name text,
  player_emoji text
)
returns public.groups
language plpgsql
security invoker
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  new_group public.groups;
  own_player_id uuid;
begin
  -- The key is what makes a retry safe, so it isn't optional here.
  if group_creation_key is null then
    raise exception 'A creation key is required' using errcode = '22004';
  end if;

  -- Two tries of the same creation wait for each other in here until the first
  -- commits, so the second one sees its player below.
  new_group := public.create_group(group_name, group_emoji, group_timezone, group_creation_key);

  select player.id
  into own_player_id
  from public.players as player
  where player.group_id = new_group.id
    and player.user_id = request_user_id;

  if own_player_id is null then
    insert into public.players (name, emoji, created_by, group_id, user_id)
    values (player_name, player_emoji, request_user_id, new_group.id, request_user_id)
    returning id into own_player_id;

    update public.profiles
    set player_id = own_player_id
    where id = request_user_id;
  end if;

  return new_group;
end;
$$;

revoke all on function public.create_group_with_player(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_group_with_player(text, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
