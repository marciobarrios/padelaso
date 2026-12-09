-- MAR-442: a match written on the web while one of its players is being
-- deleted either waits for the deletion and is refused, or lands first and
-- the deletion keeps it.
--
-- private.guard_match_players (MAR-425) refuses deleted players, but it runs
-- as the caller and can't always lock their rows: select ... for key share
-- needs the players update policy, which a linked player passes only for its
-- creator or its linked user. A deletion still in progress (delete_player_atomic holds the player
-- for update) was invisible to its check, so the match was saved with a
-- player deleted a moment later. create_match takes this lock (MAR-260).
--
-- * private.lock_match_players: a security definer helper that takes a key
--   share lock on the given players of a group the caller belongs to. It
--   returns nothing and reads nothing back. The private schema isn't exposed
--   through the API, so clients can't call it directly.
-- * private.guard_match_players: locks the players it is about to check
--   first. A deletion that started earlier makes it wait, and its check then
--   sees deleted_at. A deletion that starts later waits for this write.
--
-- No policy, grant on a table, or other function changes.

create or replace function private.lock_match_players(p_group_id uuid, p_players uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- perform reads every row, so every player gets the lock.
  perform 1
  from public.players as player
  where player.id = any(p_players)
    and player.group_id = p_group_id
    and exists (
      select 1 from public.group_members as membership
      where membership.group_id = p_group_id
        and membership.user_id = (select auth.uid())
    )
  order by player.id
  for key share of player;
end;
$$;

revoke all on function private.lock_match_players(uuid, uuid[]) from public, anon, authenticated;
grant execute on function private.lock_match_players(uuid, uuid[]) to authenticated;

create or replace function private.guard_match_players()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_team integer;
  v_players uuid[];
  v_kept uuid[];
  v_player uuid;
  v_new uuid[] := '{}'::uuid[];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.team1 is not distinct from old.team1
    and new.team2 is not distinct from old.team2
    and new.group_id is not distinct from old.group_id then
    return new;
  end if;

  foreach v_team in array array[1, 2] loop
    v_players := case v_team when 1 then new.team1 else new.team2 end;
    v_kept := case
      when tg_op = 'UPDATE' and new.group_id is not distinct from old.group_id
        then case v_team when 1 then old.team1 else old.team2 end
      else '{}'::uuid[]
    end;

    foreach v_player in array coalesce(v_players, '{}'::uuid[]) loop
      if v_player is null then
        raise exception 'A match needs real players' using errcode = '42501';
      end if;
      continue when v_player = any(v_kept);
      v_new := v_new || v_player;
    end loop;
  end loop;

  -- Waits for a deletion of any of these players that is still in progress,
  -- and holds back one that starts now until this transaction ends. Each
  -- statement below takes a new snapshot, so it sees a deletion that
  -- committed while this one waited.
  perform private.lock_match_players(new.group_id, v_new);

  foreach v_player in array v_new loop
    if not exists (
      select 1 from public.players
      where id = v_player and group_id = new.group_id and deleted_at is null
    ) then
      raise exception 'Some players are not in this group' using errcode = '42501';
    end if;
  end loop;

  return new;
end;
$$;
