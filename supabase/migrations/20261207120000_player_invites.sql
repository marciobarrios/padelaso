-- MAR-309: a personal invite links the friend who joins with it to one player.
--
-- A member sends «Invitar a Juan por WhatsApp» for a player no account has
-- yet. The link is the group's invite link plus a token:
-- /join/CODE?p=TOKEN. Joining with it adds the member to the group and links
-- that player in the same transaction, without the «¿Quién eres?» step.
--
--   * private.player_invites holds the tokens: random, made here, one open
--     token per player, group code and sender (each sender's link names
--     them). Members never read the table; they get a token from
--     create_player_invite and use it through the two functions below.
--   * A token links once. It stops linking when it was used, when the player
--     has an account (linked another way), when the player is deleted, or
--     when the group's code is regenerated (the token remembers the code it
--     was made for). In every case the link still works as the plain group
--     invite, while the code is current.

create table private.player_invites (
  token text primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  -- The group's code when the token was made; a regenerated code retires it.
  invite_code text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null
);

-- One open token per player, code and sender, so sending the invite twice
-- sends the same link.
create unique index player_invites_open_idx
  on private.player_invites (player_id, invite_code, created_by)
  where used_at is null;
create index player_invites_group_id_idx on private.player_invites (group_id);

alter table private.player_invites enable row level security;
revoke all on table private.player_invites from public, anon, authenticated;

-- ------------------------------------------------------------
-- Making a personal invite
-- ------------------------------------------------------------

-- Any member of the player's group, for a player no account has. Returns the
-- caller's open token for the group's current code, or a new one, with that
-- code: {"token": ..., "invite_code": ...}. The client builds the link from both,
-- so a code regenerated since it loaded the group can't end up in the link.
create function public.create_player_invite(target_player_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  target public.players;
  current_code text;
  invite_token text;
begin
  if request_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select player.*
  into target
  from public.players as player
  where player.id = target_player_id
    and player.deleted_at is null
    and player.group_id in (select private.user_group_ids(request_user_id));

  if not found then
    raise exception 'Player not found' using errcode = 'P0002';
  end if;

  if target.user_id is not null then
    raise exception 'This player already has an account' using errcode = '23505';
  end if;

  select invited_group.invite_code
  into current_code
  from public.groups as invited_group
  where invited_group.id = target.group_id;

  -- Two taps at once get the same token.
  perform pg_advisory_xact_lock(hashtextextended('player_invites:' || target.id::text, 0));

  select invite.token
  into invite_token
  from private.player_invites as invite
  where invite.player_id = target.id
    and invite.invite_code = current_code
    and invite.created_by = request_user_id
    and invite.used_at is null;

  if not found then
    invite_token := encode(extensions.gen_random_bytes(16), 'hex');

    insert into private.player_invites (token, player_id, group_id, invite_code, created_by)
    values (invite_token, target.id, target.group_id, current_code, request_user_id);
  end if;

  return jsonb_build_object('token', invite_token, 'invite_code', current_code);
end;
$$;

revoke all on function public.create_player_invite(uuid) from public, anon, authenticated;
grant execute on function public.create_player_invite(uuid) to authenticated;

-- ------------------------------------------------------------
-- What a personal invite shows
-- ------------------------------------------------------------

-- The player the link is for, and who sent it, while the token still links.
-- No row means a plain group invite. It needs both the code and the 128-bit
-- token, so it can't be used to find codes. Signed-out visitors go through
-- the web server with the service role, as for get_group_invite_preview.
-- The inviter is named as their player in the group, else their profile name.
create function public.get_player_invite(code text, token text)
returns table (player_name text, inviter_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    player.name,
    coalesce(
      (
        select inviter_player.name
        from public.players as inviter_player
        where inviter_player.group_id = invite.group_id
          and inviter_player.user_id = invite.created_by
      ),
      (
        select nullif(btrim(profile.display_name), '')
        from public.profiles as profile
        where profile.id = invite.created_by
      )
    )
  from private.player_invites as invite
  join public.groups as invited_group
    on invited_group.id = invite.group_id
   and invited_group.invite_code = invite.invite_code
  join public.players as player
    on player.id = invite.player_id
   and player.group_id = invite.group_id
  where invite.token = lower(btrim(get_player_invite.token))
    and invited_group.invite_code = upper(btrim(get_player_invite.code))
    and invite.used_at is null
    and player.user_id is null
    and player.deleted_at is null
    and length(get_player_invite.token) <= 64
    and length(get_player_invite.code) <= 16;
$$;

revoke all on function public.get_player_invite(text, text) from public, anon, authenticated;
grant execute on function public.get_player_invite(text, text) to authenticated, service_role;

-- ------------------------------------------------------------
-- Joining with a personal invite
-- ------------------------------------------------------------

-- Joins exactly as join_group_by_code (same rate limit, same null for an
-- unknown code), then links the token's player to the caller when the token
-- still links and the caller has no player in the group yet. The group's JSON
-- gains linked_player_id: the player now linked, or null when the token fell
-- back to a plain join.
create function public.join_group_by_player_invite(code text, token text)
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
  invite private.player_invites;
  linked_player_id uuid;
begin
  joined := public.join_group_by_code(code);
  if joined is null then
    return null;
  end if;
  joined_group_id := (joined ->> 'id')::uuid;

  -- Locks the token, so two people opening the same link can't both use it.
  select candidate.*
  into invite
  from private.player_invites as candidate
  where candidate.token = lower(btrim(join_group_by_player_invite.token))
    and candidate.group_id = joined_group_id
    and candidate.invite_code = joined ->> 'invite_code'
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

revoke all on function public.join_group_by_player_invite(text, text) from public, anon, authenticated;
grant execute on function public.join_group_by_player_invite(text, text) to authenticated;

notify pgrst, 'reload schema';
