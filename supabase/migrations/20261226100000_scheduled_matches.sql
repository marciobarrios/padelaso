-- MAR-795: a group's scheduled matches, and who has signed up for each.
--
-- Any member proposes a match (when, where, how many spots) and members sign
-- up as their own player. Scheduled matches have their own tables, so stats,
-- Elo and seasons, which read public.matches, never see them.
--
-- Spots and the waiting list are not stored: sign-ups have an order, the
-- first `spots` are in and the rest wait. So a full match can't be overbooked,
-- and when someone drops out the next one is in with nothing else to write.
-- public.scheduled_match_places is the one definition of who is in.
--
--   * Members of the group read everything.
--   * The proposer and the group's admins edit or cancel the match, and can
--     take anyone off it: a player whose account left can't drop out alone.
--   * A cancelled match keeps its row (cancelled_at), so its link can say so.
--
-- New tables, view and trigger function only: nothing existing changes.
--
-- Rollback: drop the view, the two tables, then the function.

create table public.scheduled_matches (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  -- Who proposed it. Null once their account is deleted: admins keep managing it.
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  starts_at timestamptz not null,
  place text constraint scheduled_matches_place check (place = btrim(place) and char_length(place) between 1 and 100),
  court_number integer constraint scheduled_matches_court check (court_number between 1 and 99),
  spots smallint not null default 4 constraint scheduled_matches_spots check (spots between 1 and 16),
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.scheduled_matches is
  'Matches a group plans to play (MAR-795). Members read and propose; the proposer and admins edit or cancel.';

create index scheduled_matches_group_id_starts_at_idx on public.scheduled_matches (group_id, starts_at);
create index scheduled_matches_created_by_idx on public.scheduled_matches (created_by);

create table public.scheduled_match_signups (
  scheduled_match_id uuid not null references public.scheduled_matches (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  -- The order they signed up in, set by the trigger below.
  position integer not null,
  created_at timestamptz not null default now(),
  primary key (scheduled_match_id, player_id),
  constraint scheduled_match_signups_position unique (scheduled_match_id, position)
);

comment on table public.scheduled_match_signups is
  'Players signed up for a scheduled match, in order (MAR-795). Read who is in from scheduled_match_places.';

create index scheduled_match_signups_player_id_idx on public.scheduled_match_signups (player_id);

-- Sign-ups for one match take turns: each waits for the one before to commit,
-- then goes after it. Without the lock, a sign-up that commits late could take
-- a spot already shown as someone else's.
create function private.order_scheduled_match_signup()
returns trigger
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('scheduled_match_signups:' || new.scheduled_match_id::text, 0));

  select coalesce(max(s.position), 0) + 1
  into new.position
  from public.scheduled_match_signups as s
  where s.scheduled_match_id = new.scheduled_match_id;

  return new;
end;
$$;

revoke all on function private.order_scheduled_match_signup() from public, anon, authenticated;

create trigger scheduled_match_signups_order
  before insert on public.scheduled_match_signups
  for each row
  execute function private.order_scheduled_match_signup();

-- Who is in and who waits, in order. A deleted player holds no spot.
create view public.scheduled_match_places
with (security_invoker = true)
as
select
  s.scheduled_match_id,
  s.player_id,
  row_number() over (partition by s.scheduled_match_id order by s.position) as place,
  row_number() over (partition by s.scheduled_match_id order by s.position) > m.spots as waiting
from public.scheduled_match_signups as s
join public.scheduled_matches as m on m.id = s.scheduled_match_id
join public.players as p on p.id = s.player_id and p.deleted_at is null;

comment on view public.scheduled_match_places is
  'Each scheduled match''s players in sign-up order, and whether they are on the waiting list (MAR-795).';

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------

alter table public.scheduled_matches enable row level security;
alter table public.scheduled_match_signups enable row level security;

revoke all on table public.scheduled_matches, public.scheduled_match_signups, public.scheduled_match_places
  from public, anon, authenticated;

grant select on table public.scheduled_matches, public.scheduled_match_signups, public.scheduled_match_places
  to authenticated;
grant insert (group_id, starts_at, place, court_number, spots) on table public.scheduled_matches to authenticated;
grant update (starts_at, place, court_number, spots, cancelled_at) on table public.scheduled_matches to authenticated;
grant insert (scheduled_match_id, player_id) on table public.scheduled_match_signups to authenticated;
grant delete on table public.scheduled_match_signups to authenticated;

create policy "Members read their groups' scheduled matches"
  on public.scheduled_matches for select
  to authenticated
  using (group_id in (select private.user_group_ids((select auth.uid()))));

create policy "Members propose matches in their groups"
  on public.scheduled_matches for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and group_id in (select private.user_group_ids((select auth.uid())))
  );

create policy "The proposer and admins change a scheduled match"
  on public.scheduled_matches for update
  to authenticated
  using (
    (created_by = (select auth.uid()) and group_id in (select private.user_group_ids((select auth.uid()))))
    or group_id in (select private.user_admin_group_ids((select auth.uid())))
  );

create policy "Members read their groups' sign-ups"
  on public.scheduled_match_signups for select
  to authenticated
  using (exists (
    select 1 from public.scheduled_matches as m
    where m.id = scheduled_match_signups.scheduled_match_id
      and m.group_id in (select private.user_group_ids((select auth.uid())))
  ));

create policy "Members sign up as their own player before the match starts"
  on public.scheduled_match_signups for insert
  to authenticated
  with check (exists (
    select 1
    from public.scheduled_matches as m
    join public.players as p on p.group_id = m.group_id
    where m.id = scheduled_match_signups.scheduled_match_id
      and m.group_id in (select private.user_group_ids((select auth.uid())))
      and m.cancelled_at is null
      and m.starts_at > now()
      and p.id = scheduled_match_signups.player_id
      and p.user_id = (select auth.uid())
      and p.deleted_at is null
  ));

create policy "Members drop out, and the proposer and admins remove anyone"
  on public.scheduled_match_signups for delete
  to authenticated
  using (exists (
    select 1
    from public.scheduled_matches as m
    where m.id = scheduled_match_signups.scheduled_match_id
      and m.group_id in (select private.user_group_ids((select auth.uid())))
      and (
        m.created_by = (select auth.uid())
        or m.group_id in (select private.user_admin_group_ids((select auth.uid())))
        or exists (
          select 1 from public.players as p
          where p.id = scheduled_match_signups.player_id
            and p.user_id = (select auth.uid())
        )
      )
  ));

-- MAR-144: OAuth client tokens (MCP) get no direct access.
create policy "OAuth clients have no access"
  on public.scheduled_matches as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

create policy "OAuth clients have no access"
  on public.scheduled_match_signups as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

notify pgrst, 'reload schema';
