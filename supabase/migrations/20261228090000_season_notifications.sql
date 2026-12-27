-- MAR-822: tell people about their season: that it closes soon, how it ended,
-- and that someone overtook them in its table.
--
--   * Seasons now close on their own: a job closes those due, where only
--     opening the app did before. Reading still closes them too.
--   * Closing soon goes out at 10:00 on the day before the season's last one,
--     and the result at 10:00 on the day after it, in the group's time, to
--     everyone in the table.
--   * A match write notes that its group's tables changed. When two minutes
--     pass without another, a job compares who is ahead of each player with who
--     was the last time. So a burst is one notification, and a mistake
--     corrected meanwhile is none. Whoever wrote the match isn't told.
--
-- As in MAR-819, what a notification says is read when it's claimed. One that
-- no longer holds (back in front, seasons turned off) is dropped.
--
-- Security definer: note_season_change, because the apps can't reach the table
-- it writes. It only notes the match's own group.
--
-- Changes one function: notification_content (20261227220000) knows the three
-- kinds.
--
-- Rollback: select cron.unschedule(jobname) from cron.job where jobname in
-- ('close-due-seasons', 'queue-season-closing-notifications',
-- 'queue-season-overtaken-notifications'); delete the three kinds from
-- private.notification_queue and private.notification_deliveries; drop the
-- three match triggers, note_season_change, the two queue_season_* functions,
-- close_due_seasons and the two tables; restore notification_content from
-- 20261227220000. Seasons closed meanwhile stay closed.

-- ------------------------------------------------------------
-- Seasons close on their own
-- ------------------------------------------------------------

-- The groups close_group_seasons has something to do for: a season to close,
-- or a quarter to start.
create function private.close_due_seasons()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_group_id uuid;
begin
  for v_group_id in
    select g.id
    from public.groups as g
    where g.seasons_enabled
      and (
        exists (
          select 1 from public.group_seasons as s
          where s.group_id = g.id and s.closes_at <= pg_catalog.now()
            and not exists (
              select 1 from public.group_season_snapshots as x
              where x.group_id = s.group_id and x.year = s.year and x.quarter = s.quarter
            )
        )
        or not exists (
          select 1 from public.group_seasons as s where s.group_id = g.id and s.ends_at > pg_catalog.now()
        )
      )
    order by g.id
  loop
    perform private.close_group_seasons(v_group_id);
  end loop;
end;
$$;

revoke all on function private.close_due_seasons() from public, anon, authenticated;

select cron.schedule('close-due-seasons', '*/5 * * * *', 'select private.close_due_seasons()');

-- ------------------------------------------------------------
-- What each player has been told
-- ------------------------------------------------------------

-- By player, not account, so someone who claims theirs later hears about what
-- changes from then on.
create table private.season_told (
  season_id uuid not null references public.group_seasons (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  closing_told boolean not null default false,
  closed_told boolean not null default false,
  -- Who was ahead of them the last time the table was compared.
  ahead uuid[],
  primary key (season_id, player_id)
);

comment on table private.season_told is
  'What each player has been told about a season (MAR-822). Written by the private.queue_season_* functions.';

create index season_told_player_id_idx on private.season_told (player_id);

create table private.season_changes (
  group_id uuid primary key references public.groups (id) on delete cascade,
  changed_at timestamptz not null default now(),
  -- The accounts that wrote the matches.
  changed_by uuid[] not null default '{}'
);

comment on table private.season_changes is
  'Groups whose season tables changed, until they are compared (MAR-822). Written by private.note_season_change.';

alter table private.season_told enable row level security;
alter table private.season_changes enable row level security;
revoke all on table private.season_told, private.season_changes from public, anon, authenticated, service_role;

-- The current tables are where the comparing starts: nobody is told about them.
insert into private.season_changes (group_id)
select g.id from public.groups as g;

create function private.note_season_change()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_group_id uuid := case when tg_op = 'DELETE' then old.group_id else new.group_id end;
  v_changed_by uuid[];
begin
  -- As in queue_match_recorded: at depth 2 this match was finished by the next
  -- one starting, and whoever started that one doesn't know.
  if pg_catalog.pg_trigger_depth() = 1 then
    v_changed_by := array[(select auth.uid())];
  end if;
  -- The Watch and the Shortcut have no account, but the match does.
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.finished_at is null) then
    v_changed_by := v_changed_by || new.created_by;
  end if;

  -- Nothing while the group itself is being deleted.
  insert into private.season_changes as c (group_id, changed_by)
  select g.id, coalesce(pg_catalog.array_remove(v_changed_by, null), '{}')
  from public.groups as g
  where g.id = v_group_id
  for key share
  on conflict (group_id) do update
  set changed_at = excluded.changed_at,
      changed_by = c.changed_by || excluded.changed_by;
  return null;
end;
$$;

revoke all on function private.note_season_change() from public, anon, authenticated;

-- Named to run after matches_queue_recorded_*, which locks memberships: the
-- order queue_season_overtaken_notifications takes them in.
create trigger matches_queue_season_change_insert
  after insert on public.matches
  for each row
  when (new.finished_at is not null)
  execute function private.note_season_change();

create trigger matches_queue_season_change_update
  after update of team1, team2, sets, finished_at, date on public.matches
  for each row
  when (
    (old.finished_at is not null or new.finished_at is not null)
    and (old.team1, old.team2, old.sets, old.finished_at, old.date)
      is distinct from (new.team1, new.team2, new.sets, new.finished_at, new.date)
  )
  execute function private.note_season_change();

create trigger matches_queue_season_change_delete
  after delete on public.matches
  for each row
  when (old.finished_at is not null)
  execute function private.note_season_change();

-- ------------------------------------------------------------
-- Every minute
-- ------------------------------------------------------------

-- Two jobs, so each locks memberships in the order they are locked in
-- everywhere, and a failure in one doesn't stop the other notifications.

create function private.queue_season_closing_notifications()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v record;
begin
  -- Closing soon, and closed. closes_at is midnight after the last day. A
  -- result two days old isn't news: seasons turned on again, or old matches.
  for v in
    select s.id, s.group_id, s.status = 'closed' as closed, own.player_id, p.user_id
    from public.group_seasons as s
    join public.groups as g on g.id = s.group_id and g.seasons_enabled
    join public.group_season_standings as own
      on own.group_id = s.group_id and own.year = s.year and own.quarter = s.quarter
    join public.players as p on p.id = own.player_id and p.deleted_at is null
    join public.group_members as gm on gm.group_id = s.group_id and gm.user_id = p.user_id
    left join private.season_told as t on t.season_id = s.id and t.player_id = own.player_id
    where case when s.status = 'closed'
      then pg_catalog.now() >= s.closes_at + interval '10 hours'
        and pg_catalog.now() < s.closes_at + interval '2 days'
        and t.closed_told is not true
      else pg_catalog.now() >= s.closes_at - interval '38 hours'
        and pg_catalog.now() < s.closes_at
        and t.closing_told is not true
    end
    -- The order memberships are locked in everywhere.
    order by s.group_id, p.user_id
  loop
    perform private.queue_notification(v.group_id, v.user_id,
      case when v.closed then 'season_closed' else 'season_closing' end, v.id, pg_catalog.now());

    insert into private.season_told as t (season_id, player_id, closing_told, closed_told)
    values (v.id, v.player_id, not v.closed, v.closed)
    on conflict (season_id, player_id) do update
    set closing_told = t.closing_told or excluded.closing_told,
        closed_told = t.closed_told or excluded.closed_told;
  end loop;
end;
$$;

revoke all on function private.queue_season_closing_notifications() from public, anon, authenticated;

select cron.schedule('queue-season-closing-notifications', '* * * * *',
  'select private.queue_season_closing_notifications()');

create function private.queue_season_overtaken_notifications()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v record;
  v_group_id uuid;
  v_changed_by uuid[];
  v_overtaken_by uuid[];
begin
  -- In the seasons still open.
  for v_group_id in
    select c.group_id
    from private.season_changes as c
    where c.changed_at <= pg_catalog.now() - interval '2 minutes'
    order by c.group_id
  loop
    -- The memberships first, as a match write does.
    perform 1
    from public.group_members as gm
    where gm.group_id = v_group_id
    order by gm.user_id
    for key share;

    delete from private.season_changes as c
    where c.group_id = v_group_id and c.changed_at <= pg_catalog.now() - interval '2 minutes'
    returning c.changed_by into v_changed_by;
    -- Changed again just now.
    continue when not found;

    for v in
      select s.id, own.player_id, p.user_id, g.seasons_enabled, t.ahead as was_ahead,
        array(
          select other.player_id
          from public.group_season_standings as other
          where other.group_id = s.group_id and other.year = s.year and other.quarter = s.quarter
            and other.rank < own.rank
        ) as ahead
      from public.group_seasons as s
      join public.groups as g on g.id = s.group_id
      join public.group_season_standings as own
        on own.group_id = s.group_id and own.year = s.year and own.quarter = s.quarter
      join public.players as p on p.id = own.player_id
      left join private.season_told as t on t.season_id = s.id and t.player_id = own.player_id
      where s.group_id = v_group_id and s.closes_at > pg_catalog.now()
      order by p.user_id, s.id
    loop
      v_overtaken_by := array(
        select pg_catalog.unnest(v.ahead) except select pg_catalog.unnest(v.was_ahead)
      );
      -- Someone new in the table had no place to lose.
      if v.was_ahead is not null and pg_catalog.cardinality(v_overtaken_by) > 0
        and v.seasons_enabled and v.user_id is not null and v.user_id <> all (v_changed_by)
      then
        perform private.queue_notification(v_group_id, v.user_id, 'season_overtaken', v.id, pg_catalog.now(),
          pg_catalog.jsonb_build_object('players', v_overtaken_by));
      end if;

      insert into private.season_told (season_id, player_id, ahead)
      values (v.id, v.player_id, v.ahead)
      on conflict (season_id, player_id) do update
      set ahead = excluded.ahead;
    end loop;
  end loop;
end;
$$;

revoke all on function private.queue_season_overtaken_notifications() from public, anon, authenticated;

select cron.schedule('queue-season-overtaken-notifications', '* * * * *',
  'select private.queue_season_overtaken_notifications()');

-- ------------------------------------------------------------
-- What they say
-- ------------------------------------------------------------

-- As in 20261227220000, plus the season: only for someone in its table.
-- `players` are those who overtook them and are still ahead.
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
  end;
$$;
