-- MAR-498: the yearly Wrapped's final edition, frozen on its first read.
--
-- From 1 January the Wrapped of the year that ended is «Definitivo». The
-- first time a member reads it, the web app stores the data it was worked out
-- from (the sets and moments known when the year ended, their votes, the
-- deleted players) and serves every later read from that row. A set corrected
-- or deleted afterwards no longer changes anyone's Wrapped. Names and
-- opt-outs are read live, never stored here.
--
-- Members of the group read the row. Nobody writes it through the API: the
-- server stores it with the service role after reading the same data as the
-- member (RLS), and never replaces it.
--
-- New table only: nothing existing changes.

create table public.wrapped_snapshots (
  group_id uuid not null references public.groups on delete cascade,
  year smallint not null constraint wrapped_snapshots_year check (year between 2000 and 2100),
  -- @padelaso/domain's WrappedSnapshot, as JSON.
  snapshot jsonb not null constraint wrapped_snapshots_snapshot check (jsonb_typeof(snapshot) = 'object'),
  taken_at timestamptz not null default now(),
  primary key (group_id, year)
);

comment on table public.wrapped_snapshots is
  'The data each group''s final Wrapped of a year was worked out from, stored on its first read from 1 January (MAR-498). Members read; the server writes it once with the service role.';

alter table public.wrapped_snapshots enable row level security;

revoke all on table public.wrapped_snapshots from public, anon, authenticated;
grant select on table public.wrapped_snapshots to authenticated;
-- Explicit, not left to the project's default privileges.
grant select, insert on table public.wrapped_snapshots to service_role;

create policy "Members read their groups' Wrapped snapshots"
  on public.wrapped_snapshots for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

-- MAR-144: OAuth client tokens (MCP) get no direct access. The Data API
-- pre-request guard already refuses tables it doesn't list; this covers
-- GraphQL and Realtime, and keeps oauth_client_lockdown_test's every-table
-- check true.
create policy "OAuth clients have no access"
  on public.wrapped_snapshots as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
