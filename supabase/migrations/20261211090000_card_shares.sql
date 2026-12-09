-- MAR-481: count how image cards get shared, to learn which cards people use.
--
-- One row each time a member shares, saves or copies the link of a card, from
-- the web or the phone app. No user, no names, no ids of what the card shows:
-- only the group (to tell one busy group from general use), the card, its
-- size, what was done with it and where.
--
-- Members insert rows for their own groups. Nobody reads them through the
-- API: the owner reads them with SQL (the service role or the dashboard).
create table public.card_shares (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups on delete cascade,
  -- The card's route name, as in /api/cards/<card> (cardImagePath).
  card text not null constraint card_shares_card_name check (card ~ '^[a-z][a-z0-9-]{0,39}$'),
  format text not null constraint card_shares_format check (format in ('story', 'square')),
  action text not null constraint card_shares_action check (action in ('share', 'save', 'copy_link')),
  platform text not null constraint card_shares_platform check (platform in ('web', 'ios', 'android')),
  created_at timestamptz not null default now()
);

comment on table public.card_shares is
  'Image card shares (MAR-481): which card, size, action and platform, per group. Insert-only for members; read with SQL.';

create index card_shares_group_id_idx on public.card_shares (group_id);

alter table public.card_shares enable row level security;

revoke all on table public.card_shares from public, anon, authenticated;
grant insert (group_id, card, format, action, platform) on table public.card_shares to authenticated;

create policy "Members record shares in their groups"
  on public.card_shares for insert
  to authenticated
  with check (group_id in (select private.user_group_ids((select auth.uid()))));

-- MAR-144: OAuth client tokens (MCP) get no direct access. The Data API
-- pre-request guard already refuses /card_shares; this covers GraphQL and
-- Realtime, and keeps oauth_client_lockdown_test's every-table check true.
create policy "OAuth clients have no access"
  on public.card_shares as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
