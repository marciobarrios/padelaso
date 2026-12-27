-- MAR-817: the phones that get notifications, the kinds each person turned
-- off, and the notifications waiting to be sent. Nothing fills the queue or
-- sends from it yet (MAR-819 and later).
--
--   * A phone belongs to the session that registered it, so signing out or
--     deleting the account removes it, whatever the app manages to clean up.
--   * Every kind is on until turned off, per group. Turning one off also drops
--     what was waiting.
--   * Leaving the group removes the person's settings and waiting
--     notifications there: both hang from the membership.
--
-- New objects only: nothing existing changes.
--
-- Rollback: drop register_notification_device and queue_notification, the
-- three tables, drop_muted_notifications, then the domain. It loses registered
-- phones (the app registers them again) and the settings.

create domain public.notification_kind as text
  constraint notification_kind_known check (value in (
    'match_recorded',
    'voting_open',
    'friend_joined',
    'season_closing',
    'season_closed',
    'season_overtaken',
    'scheduled_match_signup',
    'scheduled_match_full',
    'scheduled_match_reminder'
  ));

-- ------------------------------------------------------------
-- Phones
-- ------------------------------------------------------------

create table public.notification_devices (
  -- The push token, which names one install of the app. One account at a time.
  token text primary key constraint notification_devices_token check (char_length(token) between 1 and 4096),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null references auth.sessions (id) on delete cascade,
  platform text not null constraint notification_devices_platform check (platform in ('ios', 'android')),
  -- The language the app is showing: the account's own can be null (Automático).
  -- Same codes as user_preferences_locale_supported; widen both together.
  locale text not null constraint notification_devices_locale check (locale in ('es', 'en', 'ca')),
  updated_at timestamptz not null default now()
);

comment on table public.notification_devices is
  'Phones that get notifications, each with the account signed in on it (MAR-817). Written by register_notification_device.';

create index notification_devices_user_id_idx on public.notification_devices (user_id);
create index notification_devices_session_id_idx on public.notification_devices (session_id);

-- Registers the caller's phone, or updates it. Security definer: the phone may
-- still be registered to the account that used it before, whose row the caller
-- can't see. Only someone holding the phone's token can move it.
create function public.register_notification_device(token text, platform text, locale text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'Only a person signed in to the app can register a phone' using errcode = '42501';
  end if;

  insert into public.notification_devices as d (token, user_id, session_id, platform, locale)
  values (
    register_notification_device.token,
    (select auth.uid()),
    (select auth.jwt() ->> 'session_id')::uuid,
    register_notification_device.platform,
    register_notification_device.locale
  )
  on conflict on constraint notification_devices_pkey do update
  set user_id = excluded.user_id,
      session_id = excluded.session_id,
      platform = excluded.platform,
      locale = excluded.locale,
      updated_at = now();
end;
$$;

revoke all on function public.register_notification_device(text, text, text) from public, anon, authenticated;
grant execute on function public.register_notification_device(text, text, text) to authenticated;

-- ------------------------------------------------------------
-- Settings: a row is a kind turned off in a group
-- ------------------------------------------------------------

create table public.notification_mutes (
  group_id uuid not null,
  user_id uuid not null default auth.uid(),
  kind public.notification_kind not null,
  primary key (group_id, user_id, kind),
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);

comment on table public.notification_mutes is
  'Notification kinds each member turned off in a group (MAR-817). No row means the kind is on.';

create index notification_mutes_user_id_idx on public.notification_mutes (user_id);

-- ------------------------------------------------------------
-- Queue
-- ------------------------------------------------------------

create table private.notification_queue (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  user_id uuid not null,
  kind public.notification_kind not null,
  -- What it's about (a match, a season, a group). One waiting per person,
  -- kind and subject, so a burst becomes one notification.
  subject_id uuid not null,
  details jsonb not null default '{}',
  send_after timestamptz not null,
  constraint notification_queue_one_waiting unique (user_id, kind, subject_id),
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);

comment on table private.notification_queue is
  'Notifications waiting to be sent (MAR-817). Written by private.queue_notification.';

create index notification_queue_group_id_user_id_idx on private.notification_queue (group_id, user_id);
create index notification_queue_send_after_idx on private.notification_queue (send_after);

-- Queues a notification, or replaces the one waiting about the same subject,
-- with its new details and time. Does nothing for someone who isn't in the
-- group or turned the kind off, so it never fails the write that caused it.
create function private.queue_notification(
  p_group_id uuid,
  p_user_id uuid,
  p_kind public.notification_kind,
  p_subject_id uuid,
  p_send_after timestamptz,
  p_details jsonb default '{}'
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  -- Takes turns with drop_muted_notifications, and is its own statement so the
  -- check below sees a mute it waited for.
  perform 1
  from public.group_members as gm
  where gm.group_id = p_group_id and gm.user_id = p_user_id
  for key share;

  if not found or exists (
    select 1 from public.notification_mutes as m
    where m.group_id = p_group_id and m.user_id = p_user_id and m.kind = p_kind
  ) then
    return;
  end if;

  insert into private.notification_queue (group_id, user_id, kind, subject_id, send_after, details)
  values (p_group_id, p_user_id, p_kind, p_subject_id, p_send_after, p_details)
  on conflict on constraint notification_queue_one_waiting do update
  set send_after = excluded.send_after,
      details = excluded.details;
end;
$$;

revoke all on function private.queue_notification(uuid, uuid, public.notification_kind, uuid, timestamptz, jsonb)
  from public, anon, authenticated;

-- Turning a kind off drops what was waiting. Security definer: the apps can't
-- reach the queue. It only touches the row's own person, group and kind, and
-- members can only write rows for themselves.
create function private.drop_muted_notifications()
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

  return new;
end;
$$;

revoke all on function private.drop_muted_notifications() from public, anon, authenticated;

create trigger notification_mutes_drop_waiting
  before insert on public.notification_mutes
  for each row
  execute function private.drop_muted_notifications();

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------

alter table public.notification_devices enable row level security;
alter table public.notification_mutes enable row level security;
alter table private.notification_queue enable row level security;

revoke all on table public.notification_devices, public.notification_mutes, private.notification_queue
  from public, anon, authenticated;

grant select, delete on table public.notification_devices to authenticated;
-- user_id always comes from its default, the caller.
grant select, insert (group_id, kind), delete on table public.notification_mutes to authenticated;

create policy "Users read their own phones"
  on public.notification_devices for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users remove their own phones"
  on public.notification_devices for delete
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users read what they turned off"
  on public.notification_mutes for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Members turn kinds off in their groups"
  on public.notification_mutes for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and group_id in (select private.user_group_ids((select auth.uid())))
  );

create policy "Users turn kinds back on"
  on public.notification_mutes for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- MAR-144: OAuth client tokens (MCP) get no direct access.
create policy "OAuth clients have no access"
  on public.notification_devices as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

create policy "OAuth clients have no access"
  on public.notification_mutes as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

notify pgrst, 'reload schema';
