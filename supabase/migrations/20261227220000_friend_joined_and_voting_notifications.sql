-- MAR-821: tell a group's members when a friend joins or claims their player,
-- and tell a match's players that they can vote for its MVP.
--
-- Voting opens the moment a match is recorded, so «match recorded» says it too,
-- to whoever can still vote. «Voting is open» is only for those who turned that
-- one off: nobody gets both.
--
-- Joining a group and getting a player each note down the person, once per
-- group. A job tells the other members when five minutes pass without anyone
-- new, so joining and then picking a player is one notification, and so are
-- several friends coming in from the same link.
--
-- As in MAR-819, what a notification says is read when it's claimed. One about
-- someone who has left since, or to someone who has voted since, is dropped.
--
-- Security definer: note_group_arrival, because the apps can't reach the table
-- it writes. It only notes the row's own person and group.
--
-- Changes two functions: queue_match_recorded (20261227180000, security
-- definer, as before) picks the kind, and notification_content (20261227200000)
-- knows both kinds and whether the person can vote.
--
-- Rollback: select cron.unschedule('queue-friend-joined-notifications'); delete
-- the two kinds from private.notification_queue and
-- private.notification_deliveries; drop the two triggers, note_group_arrival,
-- queue_friend_joined_notifications and the table; restore queue_match_recorded
-- from 20261227180000 and notification_content from 20261227200000; drop
-- can_still_vote.

-- ------------------------------------------------------------
-- A friend joined
-- ------------------------------------------------------------

create table private.group_arrivals (
  group_id uuid not null,
  user_id uuid not null,
  arrived_at timestamptz not null default now(),
  primary key (group_id, user_id),
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);

comment on table private.group_arrivals is
  'People who joined a group or got their player, until its other members are told (MAR-821). Written by private.note_group_arrival.';

alter table private.group_arrivals enable row level security;
revoke all on table private.group_arrivals from public, anon, authenticated, service_role;

create function private.note_group_arrival()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Never waits for the membership, nor fails if it's gone: whoever is being
  -- removed right now isn't arriving.
  insert into private.group_arrivals as a (group_id, user_id)
  select gm.group_id, gm.user_id
  from public.group_members as gm
  where gm.group_id = new.group_id and gm.user_id = new.user_id
  for key share skip locked
  on conflict (group_id, user_id) do update
  set arrived_at = excluded.arrived_at;
  return null;
end;
$$;

revoke all on function private.note_group_arrival() from public, anon, authenticated;

create trigger group_members_note_arrival
  after insert on public.group_members
  for each row
  execute function private.note_group_arrival();

create trigger players_note_arrival_insert
  after insert on public.players
  for each row
  when (new.user_id is not null)
  execute function private.note_group_arrival();

create trigger players_note_arrival_update
  after update of user_id on public.players
  for each row
  when (new.user_id is not null and new.user_id is distinct from old.user_id)
  execute function private.note_group_arrival();

create function private.queue_friend_joined_notifications()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_group_id uuid;
  v_told record;
begin
  for v_group_id in
    select a.group_id
    from private.group_arrivals as a
    group by a.group_id
    having max(a.arrived_at) <= pg_catalog.now() - interval '5 minutes'
    order by a.group_id
  loop
    -- The memberships first, in the order they are locked in everywhere:
    -- leaving the group takes its own and then the arrival.
    perform 1
    from public.group_members as gm
    where gm.group_id = v_group_id
    order by gm.user_id
    for key share;

    for v_told in
      with arrived as (
        delete from private.group_arrivals as a
        where a.group_id = v_group_id and a.arrived_at <= pg_catalog.now() - interval '5 minutes'
        returning a.user_id, a.arrived_at
      )
      -- Someone new isn't told about those who were there before them.
      select gm.user_id, pg_catalog.jsonb_agg(arrived.user_id order by arrived.arrived_at, arrived.user_id) as people
      from public.group_members as gm
      join arrived on arrived.user_id <> gm.user_id and arrived.arrived_at > gm.joined_at
      where gm.group_id = v_group_id
      group by gm.user_id
    loop
      perform private.queue_notification(v_group_id, v_told.user_id, 'friend_joined', v_group_id, pg_catalog.now(),
        pg_catalog.jsonb_build_object('people', v_told.people));
    end loop;
  end loop;
end;
$$;

revoke all on function private.queue_friend_joined_notifications() from public, anon, authenticated;

-- Its own job, so a failure here doesn't stop the other notifications.
select cron.schedule('queue-friend-joined-notifications', '* * * * *',
  'select private.queue_friend_joined_notifications()');

-- ------------------------------------------------------------
-- Voting is open
-- ------------------------------------------------------------

-- As in 20261227180000, except for the kind.
create or replace function private.queue_match_recorded()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_send_after timestamptz := pg_catalog.now() + interval '2 minutes';
  v_told uuid[] := '{}';
begin
  if not private.match_is_season_eligible(new.finished_at, new.team1, new.team2, new.sets) then
    return null;
  end if;

  if tg_op = 'UPDATE' and private.match_is_season_eligible(old.finished_at, old.team1, old.team2, old.sets) then
    v_told := old.team1 || old.team2;
  end if;

  -- That it was recorded also says that voting is open, so only someone who
  -- turned that one off gets the other.
  perform private.queue_notification(
    new.group_id,
    told.user_id,
    (case when exists (
      select 1 from public.notification_mutes as mute
      where mute.group_id = new.group_id and mute.user_id = told.user_id and mute.kind = 'match_recorded'
    ) then 'voting_open' else 'match_recorded' end)::public.notification_kind,
    new.id,
    v_send_after
  )
  from (
    select p.user_id
    from public.players as p
    where p.id = any (new.team1 || new.team2)
      and p.id <> all (v_told)
      and p.user_id is distinct from new.created_by
      -- Nor whoever finished it. At depth 2 this match was finished by the next
      -- one starting (MAR-664), and whoever started that one doesn't know.
      and (p.user_id is distinct from (select auth.uid()) or pg_catalog.pg_trigger_depth() > 1)
      and p.user_id is not null
      and p.deleted_at is null
    -- Memberships are locked in this order everywhere, or two writes could
    -- each wait for the other.
    order by p.user_id
  ) as told;

  -- After queuing, which locks memberships: the order drop_muted_notifications
  -- takes them in.
  if tg_op = 'UPDATE' then
    update private.notification_queue as q
    set send_after = v_send_after
    where q.kind in ('match_recorded', 'voting_open') and q.subject_id = new.id;
  end if;

  return null;
end;
$$;

-- Whether someone played a finished match and hasn't voted for its MVP, the
-- only vote the apps show.
create function private.can_still_vote(p_match_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.matches as m
    join public.players as p on p.id = any (m.team1 || m.team2)
    where m.id = p_match_id and m.finished_at is not null
      and p.user_id = p_user_id and p.deleted_at is null
      and not exists (
        select 1 from public.match_votes as v
        where v.match_id = m.id and v.voter_player_id = p.id and v.vote_type = 'mvp'
      )
  );
$$;

revoke all on function private.can_still_vote(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- What they say
-- ------------------------------------------------------------

-- As in 20261227200000, plus the two kinds and `canVote`. `players` are the
-- arrivals who have a player: the apps don't name anyone else.
create or replace function private.notification_content(
  p_group_id uuid,
  p_user_id uuid,
  p_kind public.notification_kind,
  p_subject_id uuid,
  p_details jsonb
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_kind = 'match_recorded' then (
      select pg_catalog.jsonb_build_object(
        'group', g.name,
        'result', r.result,
        'ratingBefore', r.rating_before,
        'ratingAfter', r.rating_after,
        'canVote', private.can_still_vote(p_subject_id, p_user_id) and not exists (
          select 1 from public.notification_mutes as mute
          where mute.group_id = p_group_id and mute.user_id = p_user_id and mute.kind = 'voting_open'
        )
      )
      from public.group_rating_events as r
      join public.players as p on p.id = r.player_id
      join public.groups as g on g.id = r.group_id
      where r.group_id = p_group_id and r.match_id = p_subject_id
        and p.user_id = p_user_id and p.deleted_at is null
    )
    when p_kind = 'voting_open' then (
      select pg_catalog.jsonb_build_object('group', g.name)
      from public.matches as m
      join public.groups as g on g.id = m.group_id
      where m.id = p_subject_id and m.group_id = p_group_id
        and private.can_still_vote(m.id, p_user_id)
    )
    when p_kind = 'friend_joined' then (
      select pg_catalog.jsonb_build_object('group', g.name, 'members', who.members, 'players', who.names)
      from public.groups as g
      cross join lateral (
        select
          count(arrived.place) as arrivals,
          count(*) as members,
          coalesce(pg_catalog.jsonb_agg(p.name order by arrived.place) filter (
            where arrived.place is not null and p.name is not null
          ), '[]') as names
        from public.group_members as gm
        left join pg_catalog.jsonb_array_elements_text(p_details -> 'people') with ordinality as arrived (user_id, place)
          on arrived.user_id::uuid = gm.user_id
        left join public.players as p
          on p.group_id = gm.group_id and p.user_id = gm.user_id and p.deleted_at is null
        where gm.group_id = g.id
      ) as who
      where g.id = p_group_id and who.arrivals > 0
    )
    when p_kind in ('scheduled_match_signup', 'scheduled_match_full', 'scheduled_match_reminder') then (
      select pg_catalog.jsonb_build_object(
        'group', g.name,
        'timeZone', g.timezone,
        'startsAt', m.starts_at,
        'place', m.place,
        'courtNumber', m.court_number,
        'spotsLeft', m.spots - who.playing,
        'players', who.names
      )
      from public.scheduled_matches as m
      join public.groups as g on g.id = m.group_id
      cross join lateral (
        select
          count(*) filter (where not place.waiting) as playing,
          coalesce(bool_or(p.user_id = p_user_id and not place.waiting), false) as has_spot,
          coalesce(pg_catalog.jsonb_agg(p.name order by place.place) filter (
            where p.user_id is distinct from p_user_id and case p_kind
              when 'scheduled_match_signup' then
                s.created_at > (p_details ->> 'after')::timestamptz
                and s.created_at <= (p_details ->> 'until')::timestamptz
              else not place.waiting
            end
          ), '[]') as names
        from public.scheduled_match_places as place
        join public.scheduled_match_signups as s
          on s.scheduled_match_id = place.scheduled_match_id and s.player_id = place.player_id
        join public.players as p on p.id = place.player_id
        where place.scheduled_match_id = m.id
      ) as who
      where m.id = p_subject_id and m.group_id = p_group_id
        and m.cancelled_at is null
        and m.starts_at > pg_catalog.now()
        and not exists (select 1 from public.matches as r where r.scheduled_match_id = m.id)
        and who.has_spot
        and case p_kind
          when 'scheduled_match_signup' then who.names <> '[]'
          when 'scheduled_match_full' then who.playing >= m.spots
          -- Moved to later: that time has its own reminder.
          else m.starts_at <= pg_catalog.now() + interval '2 hours'
        end
    )
  end;
$$;
