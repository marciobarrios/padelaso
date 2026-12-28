-- MAR-423: tell someone when a group became theirs to run because its only
-- admin deleted their account (MAR-409).
--
--   * Each handover queues a notification (MAR-819). It waits two minutes, like
--     a recorded match: the account is deleted just after the handover.
--   * The apps show a banner in the group until it's closed. That is kept with
--     the handover, so closing it on one device closes it on all of them, and
--     drops a notification that hasn't gone out yet.
--   * Neither shows once the person is no longer an admin.
--
-- Handovers from before this get the banner, not the notification.
--
-- Security definer: queue_admin_handover, because the server's role that hands
-- a group over can't reach the queue; and the two functions the apps call,
-- because they can't reach account_private. Those two only read and close the
-- caller's own handovers.
--
-- Changes the notification_kind domain (one more value) and one function:
-- notification_content (20261228090000) knows the new kind.
--
-- Rollback, before reverting the apps' code: the earlier sender can't read the
-- new kind, and loses every notification it claimed along with one. Drop the
-- trigger; delete the kind from private.notification_queue,
-- private.notification_deliveries and public.notification_mutes; restore
-- notification_content from 20261228090000 and the domain's check from
-- 20261227090000. After reverting the code, drop the three functions and the
-- column.

alter domain public.notification_kind drop constraint notification_kind_known;
alter domain public.notification_kind add constraint notification_kind_known check (value in (
  'match_recorded',
  'voting_open',
  'friend_joined',
  'season_closing',
  'season_closed',
  'season_overtaken',
  'scheduled_match_signup',
  'scheduled_match_full',
  'scheduled_match_reminder',
  'admin_handover'
));

alter table account_private.group_admin_handovers add column dismissed_at timestamptz;

comment on column account_private.group_admin_handovers.dismissed_at is
  'When the new admin closed the notice about it (MAR-423). Null: it still shows.';

-- ------------------------------------------------------------
-- The notification
-- ------------------------------------------------------------

create function private.queue_admin_handover()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.queue_notification(new.group_id, new.new_admin_id, 'admin_handover', new.id,
    pg_catalog.now() + interval '2 minutes');
  return null;
end;
$$;

revoke all on function private.queue_admin_handover() from public, anon, authenticated;

create trigger group_admin_handovers_queue_notification
  after insert on account_private.group_admin_handovers
  for each row
  execute function private.queue_admin_handover();

-- As in 20261228090000, plus admin_handover.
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
        -- That the match was recorded says it too.
        and exists (
          select 1 from public.notification_mutes as mute
          where mute.group_id = p_group_id and mute.user_id = p_user_id and mute.kind = 'match_recorded'
        )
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
    when p_kind in ('season_closing', 'season_closed', 'season_overtaken') then (
      select pg_catalog.jsonb_build_object(
        'group', g.name,
        'timeZone', s.timezone,
        'year', s.year,
        'quarter', s.quarter,
        'closesAt', s.closes_at,
        'rank', own.rank,
        'awards', won.awards,
        'players', ahead.names
      )
      from public.group_seasons as s
      join public.groups as g on g.id = s.group_id
      join public.group_season_standings as own
        on own.group_id = s.group_id and own.year = s.year and own.quarter = s.quarter
      join public.players as p on p.id = own.player_id
      cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(distinct a.award), '[]') as awards
        from public.group_season_awards as a
        where a.group_id = s.group_id and a.year = s.year and a.quarter = s.quarter and a.player_id = own.player_id
      ) as won
      cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(o.name order by other.rank, o.name), '[]') as names
        from public.group_season_standings as other
        join public.players as o on o.id = other.player_id
        where other.group_id = s.group_id and other.year = s.year and other.quarter = s.quarter
          and other.rank < own.rank
          and p_details -> 'players' ? other.player_id::text
      ) as ahead
      where s.id = p_subject_id and s.group_id = p_group_id
        and g.seasons_enabled
        and p.user_id = p_user_id and p.deleted_at is null
        and case p_kind
          when 'season_closed' then s.status = 'closed'
          when 'season_overtaken' then s.closes_at > pg_catalog.now() and ahead.names <> '[]'
          else s.closes_at > pg_catalog.now()
        end
    )
    when p_kind = 'admin_handover' then (
      select pg_catalog.jsonb_build_object('group', g.name)
      from account_private.group_admin_handovers as h
      join public.groups as g on g.id = h.group_id
      join public.group_members as gm on gm.group_id = h.group_id and gm.user_id = h.new_admin_id
      where h.id = p_subject_id and h.group_id = p_group_id and h.new_admin_id = p_user_id
        and h.dismissed_at is null and gm.role = 'admin'
    )
  end;
$$;

-- ------------------------------------------------------------
-- The banner
-- ------------------------------------------------------------

-- Whether the caller has a handover of this group to be told about.
create function public.has_admin_handover_notice(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from account_private.group_admin_handovers as h
    join public.group_members as gm on gm.group_id = h.group_id and gm.user_id = h.new_admin_id
    where h.group_id = p_group_id and h.new_admin_id = (select auth.uid())
      and h.dismissed_at is null and gm.role = 'admin'
      and (select auth.jwt() ->> 'client_id') is null
  );
$$;

-- Closes the notice for good. Safe to repeat.
create function public.dismiss_admin_handover_notice(p_group_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update account_private.group_admin_handovers as h
  set dismissed_at = pg_catalog.now()
  where h.group_id = p_group_id and h.new_admin_id = (select auth.uid())
    and h.dismissed_at is null
    and (select auth.jwt() ->> 'client_id') is null;
$$;

revoke all on function public.has_admin_handover_notice(uuid) from public, anon, authenticated;
revoke all on function public.dismiss_admin_handover_notice(uuid) from public, anon, authenticated;
grant execute on function public.has_admin_handover_notice(uuid) to authenticated;
grant execute on function public.dismiss_admin_handover_notice(uuid) to authenticated;

notify pgrst, 'reload schema';
