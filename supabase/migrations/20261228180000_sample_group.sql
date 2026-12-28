-- MAR-832: a made-up group that everyone signed in can read and nobody can
-- change, so a new person can look around before creating their own (MAR-552).
--
--   * It is one group with a fixed ID, 5a3b1e00-0000-4000-8000-000000000552.
--     supabase/ops/sample_group.sql creates it and brings its dates up to
--     today. Until that runs, these rules match no rows.
--   * It can't have members. Every write path, in RLS and in the functions,
--     asks for membership, so a constraint on group_members is what keeps it
--     read-only, whatever code or invite someone tries.
--   * Reading it is a second select policy on the tables the apps read, and
--     private.can_read_group in the four functions that check membership
--     themselves. Nothing else about those functions changes.
--   * public.groups stays members-only: apps already installed list every group
--     they can read. Clients know the sample by its ID.
--   * OAuth clients (MCP) can't read it, nor can signed-out callers. It has no
--     policy on members, Wrapped or scheduled matches: those stay empty.
--
-- Rollback: drop the nine "Signed-in people read the sample group" policies,
-- restore the four functions from 20261117090000, 20261128120000,
-- 20261202100000 and 20261202120000, drop private.can_read_group, the
-- group_members_not_sample constraint and private.sample_group_id, and delete
-- the group.

create function private.sample_group_id()
returns uuid
language sql
immutable
set search_path = ''
as $$
  select '5a3b1e00-0000-4000-8000-000000000552'::uuid;
$$;

revoke all on function private.sample_group_id() from public, anon, authenticated;
-- The policies below run as the caller.
grant execute on function private.sample_group_id() to authenticated;

-- The ID is spelled out: a check runs with the rights of whoever inserts.
alter table public.group_members
  add constraint group_members_not_sample
  check (group_id <> '5a3b1e00-0000-4000-8000-000000000552'::uuid);

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------

create policy "Signed-in people read the sample group" on public.players
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.matches
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.group_rating_events
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.group_season_standings
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.group_season_awards
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.group_season_snapshots
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.group_season_challenges
  for select to authenticated
  using (group_id = private.sample_group_id() and (select auth.jwt() ->> 'client_id') is null);

create policy "Signed-in people read the sample group" on public.match_events
  for select to authenticated
  using (
    match_id in (select m.id from public.matches as m where m.group_id = private.sample_group_id())
    and (select auth.jwt() ->> 'client_id') is null
  );

create policy "Signed-in people read the sample group" on public.match_votes
  for select to authenticated
  using (
    match_id in (select m.id from public.matches as m where m.group_id = private.sample_group_id())
    and (select auth.jwt() ->> 'client_id') is null
  );

-- ------------------------------------------------------------
-- Functions that check membership themselves
-- ------------------------------------------------------------

-- Whether the caller may read the group: a member, or anyone signed in to the
-- apps for the sample. Only called from security definer functions, whose
-- rights it runs with.
create function private.can_read_group(p_group_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members as member
    where member.group_id = p_group_id and member.user_id = (select auth.uid())
  ) or (
    p_group_id = private.sample_group_id()
    and (select auth.uid()) is not null
    and (select auth.jwt() ->> 'client_id') is null
    and exists (select 1 from public.groups as g where g.id = p_group_id)
  );
$$;

revoke all on function private.can_read_group(uuid) from public, anon, authenticated;

-- As in 20261202100000, 20261202120000, 20261128120000 and 20261117090000, with
-- can_read_group for the membership check. Same signatures, results and grants.
create or replace function public.get_group_seasons(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_group public.groups;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select g.* into v_group
  from public.groups as g
  where g.id = p_group_id and private.can_read_group(g.id);

  if not found then
    raise exception 'Group not found' using errcode = 'P0002';
  end if;

  perform private.close_group_seasons(p_group_id, now());

  return jsonb_build_object(
    'groupId', v_group.id,
    'timezone', v_group.timezone,
    'seasonsEnabled', v_group.seasons_enabled,
    'seasons', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'year', s.year,
        'quarter', s.quarter,
        'startsOn', s.starts_on,
        'endsOn', s.ends_on,
        'timezone', s.timezone,
        'startsAt', s.starts_at,
        'endsAt', s.ends_at,
        'closesAt', s.closes_at,
        'ruleVersion', s.rule_version,
        'status', s.status,
        'backfilledAt', s.backfilled_at,
        'closedAt', s.closed_at,
        'correctedAt', (
          select max(c.corrected_at) from public.group_season_corrections as c
          where c.group_id = s.group_id and c.year = s.year and c.quarter = s.quarter
        )
      ) order by s.starts_on)
      from public.group_seasons as s
      where s.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_group_competition(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in to read seasons.');
  end if;

  if not private.can_read_group(p_group_id) then
    return match_private.error('GROUP_NOT_FOUND', 'Group not found.');
  end if;

  return jsonb_build_object(
    'status', 'found',
    -- Closes what is due, then returns the seasons, as the apps' read does.
    'seasons', public.get_group_seasons(p_group_id),
    -- Each row as the table holds it, minus the group and bookkeeping columns;
    -- @padelaso/data parses the columns it reads, so a new column can't break it.
    'ratingEvents', coalesce((
      select jsonb_agg(to_jsonb(e) - 'group_id' - 'projection_version' order by e.sequence, e.team, e.player_id)
      from public.group_rating_events as e
      where e.group_id = p_group_id
    ), '[]'::jsonb),
    'standings', coalesce((
      select jsonb_agg(to_jsonb(s) - 'group_id' - 'projection_version' - 'rule_version'
        order by s.year, s.quarter, s.rank, s.player_id)
      from public.group_season_standings as s
      where s.group_id = p_group_id
    ), '[]'::jsonb),
    'awards', coalesce((
      select jsonb_agg(to_jsonb(a) - 'group_id' - 'projection_version'
        order by a.year, a.quarter, a.award, a.player_id, a.week_start)
      from public.group_season_awards as a
      where a.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_group_event_stats(p_group_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in to read stats.');
  end if;

  if not private.can_read_group(p_group_id) then
    return match_private.error('GROUP_NOT_FOUND', 'Group not found.');
  end if;

  return jsonb_build_object(
    'status', 'found',
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'matchId', e.match_id, 'playerId', e.player_id, 'type', e.type
      ) order by e.created_at, e.id)
      from public.match_events as e
      join public.matches as m on m.id = e.match_id
      where m.group_id = p_group_id
    ), '[]'::jsonb),
    -- Ordered by what is returned, so the order says nothing about when anyone voted.
    'votes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'matchId', v.match_id, 'voteType', v.vote_type, 'votedForPlayerId', v.voted_for_player_id
      ) order by v.match_id, v.vote_type, v.voted_for_player_id)
      from public.match_votes as v
      join public.matches as m on m.id = v.match_id
      where m.group_id = p_group_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_match_detail(p_group_id uuid, p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_version bigint;
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in to read matches.');
  end if;

  select state.revision into v_version
  from public.matches as m
  join native_private.match_state as state on state.match_id = m.id
  where m.id = p_match_id
    and m.group_id = p_group_id
    and private.can_read_group(m.group_id);

  if not found then
    return match_private.error('MATCH_NOT_FOUND', 'Match not found in this group.');
  end if;

  return match_private.summary(p_match_id, 'found') || jsonb_build_object('version', v_version);
end;
$$;
