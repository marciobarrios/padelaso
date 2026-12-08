-- Read a group's Elo history and season standings from one snapshot (MAR-262).
--
-- @padelaso/data used to read public.group_rating_events and
-- public.group_season_standings in pages of 1,000 rows (the API's max_rows).
-- A match recorded, edited or deleted between two page requests replays the
-- projection, so the next page came from the newer replay: a read could skip
-- or repeat a rating event, or mix old and new ratings.
--
-- Each function returns the group's rows as one JSON array, from one
-- statement, so the whole read sees one committed state however many rows it
-- has. A single value isn't capped by max_rows. Columns and order are the
-- ones getGroupElo and getGroupSeasonStandings read, as in
-- public.get_group_competition.
--
-- Security invoker: the tables' "viewable by group members" policies still
-- decide what the caller sees, so a group the caller isn't in returns an
-- empty array. OAuth client tokens can't call them (the MAR-144 request guard
-- doesn't allow these paths). They only read.

create function public.get_group_rating_events(p_group_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(e) - 'group_id' - 'projection_version'
    order by e.sequence, e.team, e.player_id), '[]'::jsonb)
  from public.group_rating_events as e
  where e.group_id = p_group_id;
$$;

create function public.get_group_season_standings(p_group_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(s) - 'group_id' - 'projection_version' - 'rule_version'
    order by s.year, s.quarter, s.rank, s.player_id), '[]'::jsonb)
  from public.group_season_standings as s
  where s.group_id = p_group_id;
$$;

revoke all on function public.get_group_rating_events(uuid) from public, anon, authenticated;
grant execute on function public.get_group_rating_events(uuid) to authenticated;
revoke all on function public.get_group_season_standings(uuid) from public, anon, authenticated;
grant execute on function public.get_group_season_standings(uuid) to authenticated;
