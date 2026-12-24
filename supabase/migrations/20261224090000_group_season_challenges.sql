-- MAR-778: each season the group gets one shared goal, a number of matches.
--
-- The goal is worked out from earlier seasons (@padelaso/domain's
-- seasonChallengeGoal) the first time a member reads the current season, and
-- stored here. It's stored so it stays put: editing or deleting an older match
-- mid-season would otherwise move it. Progress is never stored: the apps count
-- the season's matches.
--
-- Members of the group read it, and add the current season's when it's
-- missing. The first one stored wins, and nobody changes or deletes it.
-- A season that ended before this has none.
--
-- New table only: nothing existing changes.

create table public.group_season_challenges (
  group_id uuid not null,
  year smallint not null,
  quarter smallint not null,
  -- Matches to play this season, all players together.
  goal smallint not null constraint group_season_challenges_goal check (goal between 1 and 9999),
  created_at timestamptz not null default now(),
  primary key (group_id, year, quarter),
  -- Goes with its season, and so with its group.
  constraint group_season_challenges_season foreign key (group_id, year, quarter)
    references public.group_seasons (group_id, year, quarter) on delete cascade
);

comment on table public.group_season_challenges is
  'The matches each group sets out to play in a season, stored once when the season is first read (MAR-778). Members read, and add the current season''s; it never changes.';

alter table public.group_season_challenges enable row level security;

revoke all on table public.group_season_challenges from public, anon, authenticated;
grant select on table public.group_season_challenges to authenticated;
-- Not created_at: the database dates it.
grant insert (group_id, year, quarter, goal) on table public.group_season_challenges to authenticated;

create policy "Members read their groups' season challenges"
  on public.group_season_challenges for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

create policy "Members add the current season's challenge"
  on public.group_season_challenges for insert
  to authenticated
  with check (
    group_id in (select private.user_group_ids((select auth.uid())))
    and exists (
      select 1 from public.group_seasons as season
      where season.group_id = group_season_challenges.group_id
        and season.year = group_season_challenges.year
        and season.quarter = group_season_challenges.quarter
        and season.status = 'active'
    )
  );

-- MAR-144: OAuth client tokens (MCP) get no direct access. The Data API
-- pre-request guard already refuses tables it doesn't list; this covers
-- GraphQL and Realtime, and keeps oauth_client_lockdown_test's every-table
-- check true.
create policy "OAuth clients have no access"
  on public.group_season_challenges as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
