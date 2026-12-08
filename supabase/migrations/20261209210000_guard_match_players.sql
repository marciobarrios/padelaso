-- MAR-425: a client can't put a deleted player or another group's player into
-- a match or an event.
--
-- The web app writes matches and match_events directly. Their policies check
-- only that the match belongs to one of the caller's groups, not the players,
-- so a deleted player's placeholder (MAR-257) or a player of another group
-- could be saved. MAR-260 closed this for the match RPCs; these triggers
-- close it for direct writes.
--
-- * matches: every player on a team must be an active player of the match's
--   group. An update may keep a player who was already on that same team
--   (a deleted player stays on the matches they played). A client can't tell
--   a placeholder from another group's player (RLS hides both), so this also
--   keeps a player of another group already on that team; it never adds one.
-- * match_events: a new event's player must be one of the match's players
--   and active. Clients can't update events.
--
-- Clients see only their groups' active players ("Deleted players are hidden"
-- and the group policies), so the lookups below fail for anyone else.
-- Server-side code runs as another role and keeps its own checks: the match
-- RPCs (MAR-260), native scoring commands, and the service role.
--
-- No policy, grant or existing function changes.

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
      if not exists (
        select 1 from public.players
        where id = v_player and group_id = new.group_id and deleted_at is null
      ) then
        raise exception 'Some players are not in this group' using errcode = '42501';
      end if;
    end loop;
  end loop;

  return new;
end;
$$;

revoke all on function private.guard_match_players() from public, anon, authenticated;

drop trigger if exists matches_guard_players on public.matches;
create trigger matches_guard_players
  before insert or update of team1, team2, group_id on public.matches
  for each row
  execute function private.guard_match_players();

create or replace function private.guard_match_event_player()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if not exists (
    select 1
    from public.matches as m
    join public.players as p
      on p.id = new.player_id and p.group_id = m.group_id and p.deleted_at is null
    where m.id = new.match_id
      and new.player_id = any(m.team1 || m.team2)
  ) then
    raise exception 'The player is not part of this match' using errcode = '42501';
  end if;

  return null;
end;
$$;

revoke all on function private.guard_match_event_player() from public, anon, authenticated;

-- An after trigger, so it runs after the foreign key check on player_id
-- (after triggers fire in name order, and the foreign key's "RI_..." trigger
-- sorts first). That check holds a key share lock on the player until the
-- transaction ends, so a deletion either finishes before this lookup, which
-- then sees deleted_at, or waits and removes the new event with the others.
drop trigger if exists match_events_guard_player on public.match_events;
create trigger match_events_guard_player
  after insert on public.match_events
  for each row
  execute function private.guard_match_event_player();
