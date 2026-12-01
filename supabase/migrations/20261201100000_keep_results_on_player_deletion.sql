-- ============================================================
-- Keep past match results when a player is deleted (MAR-257, slice 5 of MAR-237)
-- ============================================================
-- Product decision (owner, 2026-11-30): a deleted player's past matches keep
-- counting for historical seasons, Elo and awards, for every player. The
-- deleted player shows as a placeholder ("Jugador eliminado") and is left out
-- of the rankings of the active season and every later one.
--
-- Old semantics: delete_player_atomic removed the player from every match
-- (a team of one, so the match dropped out of seasons and Elo) and deleted
-- the player row (events and votes went with it by cascade).
--
-- New semantics:
--   * The player row stays as an anonymous placeholder: the name, emoji and
--     account link are replaced, the linked profile no longer points at it,
--     and deleted_at records when. It keeps only its id, its group and when
--     it was created; created_by is cleared too. Matches are not touched,
--     so they stay 2v2.
--   * The player's events and votes are removed, as before (the delete
--     dialog promises it; awards come from results and Elo only).
--   * Clients never see the placeholder (restrictive RLS). The apps already
--     show an id they can't resolve as "Jugador eliminado".
--   * Season standings leave the placeholder out from the quarter it was
--     deleted in onward (in the group's timezone); earlier quarters are
--     unchanged. Elo keeps all its rows, so nobody's rating moves.
--   * The deletion refreshes the group's projections in the same transaction.
--
-- One match in production lost a player under the old semantics; it can't be
-- recovered and stays ineligible.
--
-- Rollout: no client change is required. Web clients read `player_id` and a
-- numeric `updated_matches` from the result, both still returned.
-- Rollback: plans/competition-projections.md.
-- ------------------------------------------------------------

alter table public.players add column if not exists deleted_at timestamptz;

comment on column public.players.deleted_at is
  'Set when the player was deleted (MAR-257). The row is then an anonymous placeholder that keeps past match results; clients cannot read it.';

-- Restrictive: on top of the group policies, no client reads, edits, restores
-- or creates a deleted player. security definer functions (match RPCs,
-- projections) still see it, so its past matches stay valid.
drop policy if exists "Deleted players are hidden" on public.players;
create policy "Deleted players are hidden"
  on public.players as restrictive for all
  to authenticated
  using (deleted_at is null)
  with check (deleted_at is null);

-- ------------------------------------------------------------
-- Season standings (computeSeasons with deletedPlayers)
-- ------------------------------------------------------------
-- As in 20261130200000, plus: a deleted player has no row in the quarter it
-- was deleted in or any later one. Their matches still count for the other
-- three players, and the rest are ranked without them.
create or replace function private.compute_group_season_standings(p_group_id uuid, p_matches private.replay_match[])
returns table (
  year smallint,
  quarter smallint,
  player_id uuid,
  rank integer,
  matches integer,
  wins integer,
  draws integer,
  losses integer,
  points integer,
  games_for integer,
  games_against integer,
  rule_version smallint
)
language sql
stable
set search_path = ''
as $$
  with deleted as (
    select d.id, private.season_quarter_start(d.deleted_at, g.timezone) as from_quarter
    from public.players as d
    join public.groups as g on g.id = d.group_id
    where d.group_id = p_group_id and d.deleted_at is not null
  ),
  entries as (
    select
      m.quarter_start,
      p.player_id,
      case
        when m.team1_sets = m.team2_sets then 'draw'
        when (m.team1_sets > m.team2_sets) = (p.team = 1) then 'win'
        else 'loss'
      end as outcome,
      case when p.team = 1 then m.team1_games else m.team2_games end as games_for,
      case when p.team = 1 then m.team2_games else m.team1_games end as games_against
    from pg_catalog.unnest(p_matches) as m
    cross join lateral (
      select t.player_id, 1 as team from pg_catalog.unnest(m.team1) as t(player_id)
      union all
      select t.player_id, 2 as team from pg_catalog.unnest(m.team2) as t(player_id)
    ) as p
    where not exists (
      select 1 from deleted as d
      where d.id = p.player_id and m.quarter_start >= d.from_quarter
    )
  ),
  rules as (
    select q.quarter_start, r.version, r.win_points, r.draw_points, r.loss_points
    from (select distinct e.quarter_start from entries as e) as q
    cross join lateral (
      select coalesce(
        (select s.rule_version from public.group_seasons as s
         where s.group_id = p_group_id and s.starts_on = q.quarter_start),
        (select max(v.version) from public.season_rule_versions as v)
      ) as version
    ) as chosen
    join public.season_rule_versions as r on r.version = chosen.version
  ),
  tallies as (
    select
      e.quarter_start,
      e.player_id,
      r.version,
      count(*)::integer as matches,
      count(*) filter (where e.outcome = 'win')::integer as wins,
      count(*) filter (where e.outcome = 'draw')::integer as draws,
      count(*) filter (where e.outcome = 'loss')::integer as losses,
      sum(case e.outcome when 'win' then r.win_points when 'draw' then r.draw_points else r.loss_points end)::integer as points,
      sum(e.games_for)::integer as games_for,
      sum(e.games_against)::integer as games_against
    from entries as e
    join rules as r on r.quarter_start = e.quarter_start
    group by e.quarter_start, e.player_id, r.version
  )
  select
    extract(year from t.quarter_start)::smallint,
    extract(quarter from t.quarter_start)::smallint,
    t.player_id,
    (rank() over (
      partition by t.quarter_start
      order by t.points desc, t.wins desc, t.games_for - t.games_against desc
    ))::integer,
    t.matches, t.wins, t.draws, t.losses, t.points, t.games_for, t.games_against,
    t.version
  from tallies as t;
$$;

revoke all on function private.compute_group_season_standings(uuid, private.replay_match[]) from public, anon, authenticated;

-- Version 2: standings leave deleted players out from their deletion quarter.
create or replace function private.competition_projection_version()
returns smallint
language sql
immutable
set search_path = ''
as $$ select 2::smallint; $$;

revoke all on function private.competition_projection_version() from public, anon, authenticated;

-- ------------------------------------------------------------
-- Deletion
-- ------------------------------------------------------------
create or replace function public.delete_player_atomic(p_player_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  target_group_id uuid;
  kept_match_count bigint;
begin
  if request_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Lock the player while checking the delete rule: the caller created it
  -- and still belongs to its group, and it isn't deleted already.
  select target_player.group_id
  into target_group_id
  from public.players as target_player
  where target_player.id = p_player_id
    and target_player.deleted_at is null
    and target_player.created_by = request_user_id
    and exists (
      select 1
      from public.group_members as membership
      where membership.group_id = target_player.group_id
        and membership.user_id = request_user_id
    )
  for update of target_player;

  if not found then
    raise exception 'Player deletion is not allowed' using errcode = '42501';
  end if;

  select count(*)
  into kept_match_count
  from public.matches as target_match
  where target_match.group_id = target_group_id
    and (
      p_player_id = any(target_match.team1)
      or p_player_id = any(target_match.team2)
    );

  delete from public.match_events where player_id = p_player_id;
  delete from public.match_votes
  where voter_player_id = p_player_id or voted_for_player_id = p_player_id;
  update public.profiles set player_id = null where player_id = p_player_id;

  -- Clients never read this row; they show DELETED_PLAYER_LABEL
  -- (apps/app/src/lib/match-team.ts) for an id they can't resolve.
  update public.players
  set name = 'Jugador eliminado',
      emoji = '👤',
      user_id = null,
      -- The creator may be the deleted person (a self-created, linked player).
      created_by = null,
      deleted_at = pg_catalog.now()
  where id = p_player_id;

  -- The current season's ranking drops the placeholder now.
  perform public.refresh_group_projections(target_group_id);

  return jsonb_build_object(
    'player_id', p_player_id,
    -- Matches rewritten: none any more. Kept for clients that check it.
    'updated_matches', 0,
    'kept_matches', kept_match_count
  );
end;
$$;

revoke all on function public.delete_player_atomic(uuid)
  from public, anon, authenticated;
grant execute on function public.delete_player_atomic(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- Backfill at version 2. No player is deleted yet, so the rows are the same;
-- only their projection_version changes.
-- ------------------------------------------------------------
do $$
begin
  perform public.refresh_group_projections(g.id) from public.groups as g order by g.id;
end;
$$;
