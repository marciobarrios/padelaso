-- MAR-496: what each person chose about the yearly Wrapped.
--
-- 1. wrapped_banner_dismissals: an account closed the «Tu Wrapped está listo»
--    banner on Home for a year. Stored with the account, so it stays closed
--    after a reload and on other devices. Settings deletes the row to show the
--    banner again. Only the owner reads or writes their rows.
-- 2. wrapped_opt_outs: a player asked not to be named in the group's Wrapped
--    slides (their sets still count in the totals). Every member of the group
--    reads them, because the group's Wrapped is worked out for all of them;
--    only the account linked to the player adds or removes the row.
--
-- New tables only: nothing existing changes.

create table public.wrapped_banner_dismissals (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  year smallint not null constraint wrapped_banner_dismissals_year check (year between 2026 and 2100),
  dismissed_at timestamptz not null default now(),
  primary key (user_id, year)
);

comment on table public.wrapped_banner_dismissals is
  'Wrapped banners an account closed on Home (MAR-496), per year. Owner only; deleting the row shows the banner again.';

alter table public.wrapped_banner_dismissals enable row level security;

revoke all on table public.wrapped_banner_dismissals from public, anon, authenticated;
grant select, delete on table public.wrapped_banner_dismissals to authenticated;
grant insert (user_id, year) on table public.wrapped_banner_dismissals to authenticated;

create policy "Users read their own Wrapped banner choices"
  on public.wrapped_banner_dismissals for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users close their own Wrapped banner"
  on public.wrapped_banner_dismissals for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users show their own Wrapped banner again"
  on public.wrapped_banner_dismissals for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- MAR-144: OAuth client tokens (MCP) get no direct access. The Data API
-- pre-request guard already refuses tables it doesn't list; this covers
-- GraphQL and Realtime, and keeps oauth_client_lockdown_test's every-table
-- check true.
create policy "OAuth clients have no access"
  on public.wrapped_banner_dismissals as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

create table public.wrapped_opt_outs (
  player_id uuid primary key references public.players on delete cascade,
  group_id uuid not null references public.groups on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.wrapped_opt_outs is
  'Players who asked not to be named in the group''s Wrapped slides (MAR-496). Members read; only the linked account adds or removes its player.';

create index wrapped_opt_outs_group_id_idx on public.wrapped_opt_outs (group_id);

alter table public.wrapped_opt_outs enable row level security;

revoke all on table public.wrapped_opt_outs from public, anon, authenticated;
grant select, delete on table public.wrapped_opt_outs to authenticated;
grant insert (player_id, group_id) on table public.wrapped_opt_outs to authenticated;

create policy "Members read their groups' Wrapped opt-outs"
  on public.wrapped_opt_outs for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

-- The player must be the caller's own, live (players' RLS hides deleted
-- ones), and in the group the row names, in a group the caller belongs to.
create policy "Players opt themselves out of the group's Wrapped"
  on public.wrapped_opt_outs for insert
  to authenticated
  with check (
    group_id in (select private.user_group_ids((select auth.uid())))
    and exists (
      select 1 from public.players p
      where p.id = player_id
        and p.group_id = wrapped_opt_outs.group_id
        and p.user_id = (select auth.uid())
        and p.deleted_at is null
    )
  );

create policy "Players opt themselves back in to the group's Wrapped"
  on public.wrapped_opt_outs for delete
  to authenticated
  using (
    group_id in (select private.user_group_ids((select auth.uid())))
    and exists (
      select 1 from public.players p
      where p.id = player_id
        and p.group_id = wrapped_opt_outs.group_id
        and p.user_id = (select auth.uid())
    )
  );

create policy "OAuth clients have no access"
  on public.wrapped_opt_outs as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
