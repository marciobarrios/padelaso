-- MAR-820: tell people about the scheduled matches they have a spot in: who
-- signed up, that the match is full, and a reminder two hours before it.
--
-- Every minute, a job compares each coming match with what its players have
-- been told, and queues the difference. Nothing hangs from the sign-up and
-- match writes, so a notification can't fail or slow them, and whatever changes
-- who has a spot or when it starts counts the same: signing up, dropping out,
-- the waiting list moving, a new time, fewer spots, cancelling, joining from a
-- link.
--
--   * Sign-ups and a full match wait until two minutes pass without a new
--     sign-up, so several together are one notification. When they fill the
--     match, that one replaces the other.
--   * A reminder is for a start time: a match moved after it gets a new one.
--
-- As in MAR-819, what a notification says is read when it's claimed. One that
-- no longer holds (cancelled, started, recorded, moved, dropped out) is dropped.
--
-- Changes two functions from 20261227180000: notification_content knows the
-- three kinds and gets the notification's details, which claim_notifications
-- (security definer, as before) passes on.
--
-- Rollback: select cron.unschedule('queue-scheduled-match-notifications');
-- delete the three kinds from private.notification_queue and
-- private.notification_deliveries; drop queue_scheduled_match_notifications,
-- the table and the five-argument notification_content; restore
-- notification_content and claim_notifications from 20261227180000.

-- ------------------------------------------------------------
-- What each person has been told
-- ------------------------------------------------------------

create table private.scheduled_match_told (
  scheduled_match_id uuid not null references public.scheduled_matches (id) on delete cascade,
  group_id uuid not null,
  user_id uuid not null,
  -- They know about the sign-ups made until then.
  signups_until timestamptz not null,
  -- They were told it's full: once, even if someone drops out and it fills again.
  full_told boolean not null,
  -- The start time they were reminded of.
  reminded_for timestamptz,
  primary key (scheduled_match_id, user_id),
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);

comment on table private.scheduled_match_told is
  'What each person with a spot has been told about a scheduled match (MAR-820). Written by private.queue_scheduled_match_notifications.';

create index scheduled_match_told_group_id_user_id_idx on private.scheduled_match_told (group_id, user_id);

alter table private.scheduled_match_told enable row level security;
revoke all on table private.scheduled_match_told from public, anon, authenticated, service_role;

-- ------------------------------------------------------------
-- Every minute
-- ------------------------------------------------------------

create function private.queue_scheduled_match_notifications()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v record;
  v_tell_full boolean;
  v_tell_signups boolean;
  v_remind boolean;
begin
  for v in
    with coming as (
      select m.id, m.group_id, m.starts_at, m.spots,
        (select max(s.created_at) from public.scheduled_match_signups as s where s.scheduled_match_id = m.id) as last_signup
      from public.scheduled_matches as m
      where m.starts_at > pg_catalog.now()
        and m.cancelled_at is null
        and not exists (select 1 from public.matches as r where r.scheduled_match_id = m.id)
    ),
    -- With a spot, account or not.
    playing as (
      select c.*, p.user_id, s.created_at as signed_up_at,
        count(*) over (partition by c.id) >= c.spots as is_full
      from coming as c
      join public.scheduled_match_places as place on place.scheduled_match_id = c.id and not place.waiting
      join public.scheduled_match_signups as s on s.scheduled_match_id = c.id and s.player_id = place.player_id
      join public.players as p on p.id = place.player_id
    )
    select p.*,
      -- Those before their own are on the match they signed up for.
      coalesce(t.signups_until, p.signed_up_at) as knows_until,
      coalesce(t.full_told, false) as full_told,
      t.reminded_for
    from playing as p
    -- Someone who dropped out and signed up again starts over.
    left join private.scheduled_match_told as t
      on t.scheduled_match_id = p.id and t.user_id = p.user_id and t.signups_until >= p.signed_up_at
    where p.user_id is not null
    -- The order memberships are locked in everywhere.
    order by p.group_id, p.user_id, p.starts_at
  loop
    v_remind := v.starts_at <= pg_catalog.now() + interval '2 hours' and v.reminded_for is distinct from v.starts_at;
    v_tell_full := false;
    v_tell_signups := false;
    if v.last_signup <= pg_catalog.now() - interval '2 minutes' then
      v_tell_full := v.is_full and not v.full_told;
      v_tell_signups := v.last_signup > v.knows_until;
    end if;
    continue when not (v_remind or v_tell_full or v_tell_signups);

    -- As in queue_notification. Someone who has just left the group is skipped.
    perform 1
    from public.group_members as gm
    where gm.group_id = v.group_id and gm.user_id = v.user_id
    for key share;
    continue when not found;

    if v_remind then
      perform private.queue_notification(v.group_id, v.user_id, 'scheduled_match_reminder', v.id, pg_catalog.now());
    end if;

    if v_tell_full then
      perform private.queue_notification(v.group_id, v.user_id, 'scheduled_match_full', v.id, pg_catalog.now());
    end if;

    -- That it's full says it all, except to someone who turned that one off.
    if v_tell_signups and (not v_tell_full or exists (
      select 1 from public.notification_mutes as mute
      where mute.group_id = v.group_id and mute.user_id = v.user_id and mute.kind = 'scheduled_match_full'
    )) then
      perform private.queue_notification(v.group_id, v.user_id, 'scheduled_match_signup', v.id, pg_catalog.now(),
        pg_catalog.jsonb_build_object('after', v.knows_until, 'until', v.last_signup));
    end if;

    insert into private.scheduled_match_told as t
      (scheduled_match_id, group_id, user_id, signups_until, full_told, reminded_for)
    values (
      v.id, v.group_id, v.user_id,
      case when v_tell_signups then v.last_signup else v.knows_until end,
      v.full_told or v_tell_full,
      case when v_remind then v.starts_at else v.reminded_for end
    )
    on conflict (scheduled_match_id, user_id) do update
    set signups_until = excluded.signups_until,
        full_told = excluded.full_told,
        reminded_for = excluded.reminded_for;
  end loop;
end;
$$;

revoke all on function private.queue_scheduled_match_notifications() from public, anon, authenticated;

-- Its own job, so a failure here doesn't stop the other notifications.
select cron.schedule('queue-scheduled-match-notifications', '* * * * *',
  'select private.queue_scheduled_match_notifications()');

-- ------------------------------------------------------------
-- What they say
-- ------------------------------------------------------------

drop function private.notification_content(uuid, uuid, public.notification_kind, uuid);

-- As in 20261227180000, plus the scheduled matches: only for someone with a
-- spot in a match still to come. `players` are the new sign-ups, or who else
-- plays.
create function private.notification_content(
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
        'ratingAfter', r.rating_after
      )
      from public.group_rating_events as r
      join public.players as p on p.id = r.player_id
      join public.groups as g on g.id = r.group_id
      where r.group_id = p_group_id and r.match_id = p_subject_id
        and p.user_id = p_user_id and p.deleted_at is null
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

revoke all on function private.notification_content(uuid, uuid, public.notification_kind, uuid, jsonb)
  from public, anon, authenticated;

-- As in 20261227180000, but passes the details on.
create or replace function public.claim_notifications(p_key uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_messages jsonb;
  v_receipts jsonb;
begin
  perform private.check_notification_key(p_key);

  -- The phone may have moved to another account, and the match may be gone.
  delete from private.notification_deliveries as d
  where d.status = 'waiting' and d.next_at <= pg_catalog.now()
    and (
      not exists (
        select 1 from public.notification_devices as n where n.token = d.token and n.user_id = d.user_id
      )
      or private.notification_content(d.group_id, d.user_id, d.kind, d.subject_id, d.details) is null
    );

  -- Checked again here, in the statement that reads what each one says.
  with due as (
    select d.id, n.locale, said.content
    from private.notification_deliveries as d
    join public.notification_devices as n on n.token = d.token and n.user_id = d.user_id
    cross join lateral (
      select private.notification_content(d.group_id, d.user_id, d.kind, d.subject_id, d.details) as content
    ) as said
    where d.status = 'waiting' and d.next_at <= pg_catalog.now() and said.content is not null
    order by d.next_at
    limit 10
    for update of d skip locked
  ),
  claimed as (
    update private.notification_deliveries as d
    set status = 'sending', attempts = d.attempts + 1
    from due
    where d.id = due.id
    returning d.*, due.locale, due.content
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', c.id,
    'token', c.token,
    'locale', c.locale,
    'kind', c.kind,
    'groupId', c.group_id,
    'subjectId', c.subject_id,
    'content', c.content
  )), '[]')
  into v_messages
  from claimed as c;

  with due as (
    select d.id from private.notification_deliveries as d
    where d.status = 'sent' and d.next_at <= pg_catalog.now()
    order by d.next_at
    limit 500
    for update skip locked
  ),
  asked as (
    update private.notification_deliveries as d
    set next_at = pg_catalog.now() + interval '15 minutes'
    from due
    where d.id = due.id
    returning d.id, d.ticket
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.id, 'ticket', a.ticket)), '[]')
  into v_receipts
  from asked as a;

  return pg_catalog.jsonb_build_object('messages', v_messages, 'receipts', v_receipts);
end;
$$;

notify pgrst, 'reload schema';
