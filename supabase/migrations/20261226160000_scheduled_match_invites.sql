-- MAR-798: a scheduled match's link shows it to anyone who has the link, and
-- joining from it takes a spot in the same step.
--
-- The link is /partido/CODE/MATCH: the group's invite code plus the match's id.
-- Both are needed, so regenerating the group's code retires these links too,
-- and wrong ones count as wrong invite codes (MAR-311).
--
-- Two new functions; nothing existing changes. Both are security definer: the
-- caller isn't a member yet, so RLS hides the match from them.
--
-- Rollback: drop the two functions.

-- What the link shows before joining: the group's name, emoji and time zone,
-- and the match. Never the group's id or who has signed up. No row for a wrong
-- code or match. Callers are limited as in get_group_invite_preview: signed-in
-- ones per account, signed-out ones per `visitor`, which only the web server's
-- service role may name.
create function public.get_scheduled_match_invite(code text, match_id uuid, visitor text default null)
returns table (
  group_name text,
  group_emoji text,
  group_timezone text,
  starts_at timestamptz,
  place text,
  court_number integer,
  spots_left integer,
  cancelled boolean
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  attempt_subject text := case
    when request_user_id is not null then 'user:' || request_user_id::text
    else 'visitor:' || coalesce(nullif(btrim(visitor), ''), 'unknown')
  end;
begin
  perform private.check_invite_attempts(attempt_subject);

  return query
    select
      g.name,
      g.emoji,
      g.timezone,
      m.starts_at,
      m.place,
      m.court_number,
      m.spots - (
        select count(*)::integer
        from public.scheduled_match_places as p
        where p.scheduled_match_id = m.id and not p.waiting
      ),
      m.cancelled_at is not null
    from public.scheduled_matches as m
    join public.groups as g on g.id = m.group_id
    where m.id = get_scheduled_match_invite.match_id
      and g.invite_code = get_scheduled_match_invite.code;

  if not found then
    perform private.record_invite_failure(attempt_subject);
  end if;
end;
$$;

revoke all on function public.get_scheduled_match_invite(text, uuid, text) from public, anon, authenticated;
grant execute on function public.get_scheduled_match_invite(text, uuid, text) to authenticated, service_role;

-- Joins exactly as join_group_by_code (same limit, same null for an unknown
-- code), then takes a spot in the match when one is free.
--
-- A spot belongs to a player. Someone without one here gets a new player with
-- `player_name`, unless the group has players no account has linked: one of
-- them may be this person, so the app asks «¿Quién eres?» first. It also asks
-- when there is no name, or the name is taken.
--
-- The group's JSON gains:
--   * player_id: the caller's player, or null when the app has to ask.
--   * spot: 'taken' (they are in), 'free' (one is left, but they have no player
--     yet), 'full', or 'closed' (cancelled, started, or not this group's).
create function public.join_group_by_scheduled_match(
  code text,
  match_id uuid,
  player_name text,
  player_emoji text
)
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
  target public.scheduled_matches;
  own_player_id uuid;
  spot text;
begin
  -- Also holds this account's attempts lock until this commits, so a double tap
  -- takes turns and can't miss the player the first one creates.
  joined := public.join_group_by_code(code);
  if joined is null then
    return null;
  end if;
  joined_group_id := (joined ->> 'id')::uuid;

  select player.id
  into own_player_id
  from public.players as player
  where player.group_id = joined_group_id
    and player.user_id = request_user_id;

  if own_player_id is null
    and btrim(player_name) <> ''
    and not exists (
      select 1
      from public.players as player
      where player.group_id = joined_group_id
        and player.user_id is null
        and player.deleted_at is null
    )
  then
    insert into public.players (name, emoji, created_by, group_id, user_id)
    values (btrim(player_name), player_emoji, request_user_id, joined_group_id, request_user_id)
    on conflict do nothing
    returning id into own_player_id;

    update public.profiles
    set player_id = own_player_id
    where id = request_user_id
      and own_player_id is not null;
  end if;

  -- Held until this commits, so the match can't be cancelled or moved meanwhile.
  select m.*
  into target
  from public.scheduled_matches as m
  where m.id = join_group_by_scheduled_match.match_id
    and m.group_id = joined_group_id
    and m.cancelled_at is null
    and m.starts_at > now()
  for share;

  if not found then
    spot := 'closed';
  else
    -- Sign-ups take turns on this lock (order_scheduled_match_signup), so a
    -- spot counted as free below is still free when it is taken.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('scheduled_match_signups:' || target.id::text, 0));

    if exists (
      select 1
      from public.scheduled_match_places as p
      where p.scheduled_match_id = target.id and p.player_id = own_player_id and not p.waiting
    ) then
      spot := 'taken';
    elsif (
      select count(*)
      from public.scheduled_match_places as p
      where p.scheduled_match_id = target.id and not p.waiting
    ) >= target.spots then
      spot := 'full';
    elsif own_player_id is null then
      spot := 'free';
    else
      insert into public.scheduled_match_signups (scheduled_match_id, player_id)
      values (target.id, own_player_id);
      spot := 'taken';
    end if;
  end if;

  return joined || jsonb_build_object('player_id', own_player_id, 'spot', spot);
end;
$$;

revoke all on function public.join_group_by_scheduled_match(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.join_group_by_scheduled_match(text, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
