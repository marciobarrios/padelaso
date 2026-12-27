-- MAR-819: tell players when a match they played is recorded, with their Elo
-- change. The first kind that uses the queue (MAR-817), and the sender every
-- later kind uses.
--
--   1. Writing a match queues one notification per player with an account,
--      whatever wrote it. It waits two minutes, so a burst of edits is one.
--   2. Every minute, pg_cron turns due notifications into one delivery per
--      phone and, when there is something to do, calls the web app's
--      /api/notifications/send.
--   3. That route claims deliveries, writes each in the phone's language, hands
--      them to Expo's push service and reports what happened.
--
-- A delivery is claimed before it's sent and never claimed twice, so a crash
-- halfway loses a notification instead of repeating it. Only a definite
-- refusal puts it back.
--
-- What a notification says is read when it's claimed, not when it's queued: it
-- has the match's current Elo, and none is sent for a match deleted since.
--
-- Nothing is sent until the environment says where its web app is, once:
--   insert into private.notification_sender (url)
--   values ('https://app.padelaso.com/api/notifications/send');
--
-- Security definer: the match trigger and the two RPCs, because neither the
-- apps nor the service role can reach the queue. Only the service role can
-- call the RPCs, and only with the sender's key.
--
-- Rollback: select cron.unschedule('send-notifications'); drop the match
-- triggers, the functions and the two tables; restore drop_muted_notifications
-- from 20261227090000.

create extension if not exists pg_net with schema extensions;

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------

create table private.notification_sender (
  only_row boolean primary key default true check (only_row),
  url text not null,
  -- Proves to the RPCs, through the route, that the database asked.
  key uuid not null default gen_random_uuid()
);

comment on table private.notification_sender is
  'Where this environment sends notifications from (MAR-819). No row: nothing is sent.';

create table private.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  user_id uuid not null,
  kind public.notification_kind not null,
  subject_id uuid not null,
  details jsonb not null,
  token text not null references public.notification_devices (token) on delete cascade,
  -- waiting: to be sent at next_at. sending: claimed, never handed out again.
  -- sent: Expo took it; next_at is when to ask whether Apple or Google did.
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent')),
  next_at timestamptz not null default now(),
  attempts smallint not null default 0,
  ticket text,
  created_at timestamptz not null default now(),
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);

comment on table private.notification_deliveries is
  'Notifications on their way, one row per phone (MAR-819). Kept a day at most.';

create index notification_deliveries_group_id_user_id_idx on private.notification_deliveries (group_id, user_id);
create index notification_deliveries_token_idx on private.notification_deliveries (token);
create index notification_deliveries_next_at_idx on private.notification_deliveries (next_at);

alter table private.notification_sender enable row level security;
alter table private.notification_deliveries enable row level security;
revoke all on table private.notification_sender, private.notification_deliveries
  from public, anon, authenticated, service_role;

-- ------------------------------------------------------------
-- A match was recorded
-- ------------------------------------------------------------

-- Recorded means it now counts: finished, with a score. An edit to a match
-- that already counted only tells players it added, and postpones the
-- notifications still waiting.
create function private.queue_match_recorded()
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

  perform private.queue_notification(new.group_id, told.user_id, 'match_recorded', new.id, v_send_after)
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
    where q.kind = 'match_recorded' and q.subject_id = new.id;
  end if;

  return null;
end;
$$;

revoke all on function private.queue_match_recorded() from public, anon, authenticated;

create trigger matches_queue_recorded_insert
  after insert on public.matches
  for each row
  when (new.finished_at is not null)
  execute function private.queue_match_recorded();

create trigger matches_queue_recorded_update
  after update of team1, team2, sets, finished_at on public.matches
  for each row
  when (new.finished_at is not null)
  execute function private.queue_match_recorded();

-- What a notification says, for the route to write in the phone's language.
-- Only about the person it's for. Null when it no longer holds: it's dropped.
create function private.notification_content(
  p_group_id uuid,
  p_user_id uuid,
  p_kind public.notification_kind,
  p_subject_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case p_kind
    when 'match_recorded' then (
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
  end;
$$;

revoke all on function private.notification_content(uuid, uuid, public.notification_kind, uuid)
  from public, anon, authenticated;

-- ------------------------------------------------------------
-- Turning a kind off also stops deliveries
-- ------------------------------------------------------------

-- As in 20261227090000, plus the deliveries: also those sent, which would
-- otherwise come back if Apple or Google refused them.
create or replace function private.drop_muted_notifications()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Waits for notifications being queued right now, and makes later ones wait.
  perform 1
  from public.group_members as gm
  where gm.group_id = new.group_id and gm.user_id = new.user_id
  for update;

  delete from private.notification_queue as q
  where q.group_id = new.group_id and q.user_id = new.user_id and q.kind = new.kind;

  delete from private.notification_deliveries as d
  where d.group_id = new.group_id and d.user_id = new.user_id and d.kind = new.kind;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- Every minute
-- ------------------------------------------------------------

create function private.send_due_notifications()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_due record;
begin
  for v_due in
    select q.id, q.group_id, q.user_id
    from private.notification_queue as q
    where q.send_after <= pg_catalog.now()
    -- The order memberships are locked in everywhere.
    order by q.group_id, q.user_id
    limit 500
  loop
    -- The membership first, as drop_muted_notifications does: the other way
    -- round they could wait for each other.
    perform 1
    from public.group_members as gm
    where gm.group_id = v_due.group_id and gm.user_id = v_due.user_id
    for key share;

    -- One locked by a match edit is being postponed: waiting for it could
    -- make the edit wait for this.
    with due as (
      delete from private.notification_queue as q
      where q.id = (
        select free.id from private.notification_queue as free
        where free.id = v_due.id and free.send_after <= pg_catalog.now()
        for update skip locked
      )
      returning q.*
    )
    insert into private.notification_deliveries (group_id, user_id, kind, subject_id, details, token)
    select due.group_id, due.user_id, due.kind, due.subject_id, due.details, d.token
    from due
    join public.notification_devices as d on d.user_id = due.user_id;
  end loop;

  -- Expo forgets what happened to a notification after a day, and one that
  -- late isn't worth sending.
  delete from private.notification_deliveries as d
  where d.created_at < pg_catalog.now() - interval '1 day';

  if exists (
    select 1 from private.notification_deliveries as d
    where d.status in ('waiting', 'sent') and d.next_at <= pg_catalog.now()
  ) then
    perform net.http_post(
      url := s.url,
      headers := pg_catalog.jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || s.key
      ),
      timeout_milliseconds := 60000
    )
    from private.notification_sender as s;
  end if;
end;
$$;

revoke all on function private.send_due_notifications() from public, anon, authenticated;

select cron.schedule('send-notifications', '* * * * *', 'select private.send_due_notifications()');

-- ------------------------------------------------------------
-- For the route
-- ------------------------------------------------------------

create function private.check_notification_key(p_key uuid)
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from private.notification_sender as s where s.key = p_key) then
    raise exception 'Wrong notification key' using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.check_notification_key(uuid) from public, anon, authenticated;

-- Hands out up to ten notifications to send, each only once, and the sent ones
-- to ask Expo about. Few at a time: a crash loses those claimed.
create function public.claim_notifications(p_key uuid)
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
      or private.notification_content(d.group_id, d.user_id, d.kind, d.subject_id) is null
    );

  -- Checked again here, in the statement that reads what each one says.
  with due as (
    select d.id, n.locale, said.content
    from private.notification_deliveries as d
    join public.notification_devices as n on n.token = d.token and n.user_id = d.user_id
    cross join lateral (
      select private.notification_content(d.group_id, d.user_id, d.kind, d.subject_id) as content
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

-- What happened to each claimed notification, as [{id, outcome, ticket?}]:
--   accepted  Expo took it: ask in 15 minutes whether Apple or Google did.
--   refused   Definitely not sent: try again later, six times at most.
--   gone      The phone doesn't exist any more: remove it.
--   done      Delivered, or no way to know: never sent again.
create function public.record_notification_results(p_key uuid, p_results jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_result record;
begin
  perform private.check_notification_key(p_key);

  for v_result in
    select r.id, r.outcome, r.ticket
    from pg_catalog.jsonb_to_recordset(p_results) as r(id uuid, outcome text, ticket text)
  loop
    case v_result.outcome
      when 'accepted' then
        update private.notification_deliveries as d
        set status = 'sent', ticket = v_result.ticket, next_at = pg_catalog.now() + interval '15 minutes'
        where d.id = v_result.id and d.status = 'sending';
      when 'refused' then
        delete from private.notification_deliveries as d where d.id = v_result.id and d.attempts >= 6;
        -- After 2, 4, 8, 16 and 32 minutes.
        update private.notification_deliveries as d
        set status = 'waiting', ticket = null,
            next_at = pg_catalog.now() + interval '1 minute' * pg_catalog.power(2, d.attempts)
        where d.id = v_result.id and d.status in ('sending', 'sent');
      when 'gone' then
        delete from public.notification_devices as n
        using private.notification_deliveries as d
        where d.id = v_result.id and n.token = d.token;
      when 'done' then
        delete from private.notification_deliveries as d where d.id = v_result.id;
    end case;
  end loop;
end;
$$;

revoke all on function public.claim_notifications(uuid) from public, anon, authenticated;
revoke all on function public.record_notification_results(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_notifications(uuid) to service_role;
grant execute on function public.record_notification_results(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
