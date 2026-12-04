-- MAR-311: the database makes invite codes, and trying codes is rate limited.
--
-- Until now the browser made the 6-character code (Math.random) and sent it to
-- create_group, or wrote it straight into groups.invite_code to regenerate it.
-- Anyone holding a valid code can join and then record and edit matches, and
-- nothing limited how many codes one account could try.
--
--   * private.new_invite_code() draws codes from gen_random_bytes over the
--     unambiguous alphabet, skipping any code already taken. It is the column
--     default, so create_group and regenerate_group_invite_code never take a
--     code from the caller.
--   * Signed-in users can no longer write invite_code (or insert groups
--     directly; create_group is the way in).
--   * join_group_by_code and get_group_invite_preview count failed codes per
--     account (or, for signed-out previews, per visitor IP): after 10 in an
--     hour, both refuse every code, valid or not, with SQLSTATE PT429 (HTTP
--     429 from the Data API).
--
-- Existing codes are kept.

-- ------------------------------------------------------------
-- Code generation
-- ------------------------------------------------------------

-- 32 symbols, so each random byte maps to one symbol with no bias (256 = 8 × 32).
-- 32^6 ≈ 1.07 billion codes. A taken code is drawn again; the unique
-- constraint still guards the rare race between two creations.
create function private.new_invite_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  random_bytes bytea;
  candidate text;
begin
  loop
    random_bytes := extensions.gen_random_bytes(6);
    candidate := '';
    for i in 0..5 loop
      candidate := candidate || substr(alphabet, (get_byte(random_bytes, i) % 32) + 1, 1);
    end loop;
    -- Security definer: this check sees every group, not just the caller's.
    exit when not exists (select 1 from public.groups where invite_code = candidate);
  end loop;
  return candidate;
end;
$$;

revoke all on function private.new_invite_code() from public, anon, authenticated;

alter table public.groups alter column invite_code set default private.new_invite_code();

-- Groups are created through create_group only, and the invite code changes
-- through regenerate_group_invite_code only. Admins keep editing the rest.
drop policy if exists "Authenticated users can create groups" on public.groups;
revoke insert, update on table public.groups from anon, authenticated;
grant update (name, emoji, timezone, seasons_enabled) on table public.groups to authenticated;

-- group_invite_code is ignored and will be dropped once every client has
-- stopped sending it. Its default lets current clients omit it.
create or replace function public.create_group(
  group_name text,
  group_emoji text,
  group_invite_code text default null,
  group_timezone text default null
)
returns public.groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  new_group public.groups;
begin
  if request_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.groups (name, emoji, created_by, timezone)
  values (
    group_name,
    group_emoji,
    request_user_id,
    case when private.is_iana_timezone(group_timezone) then group_timezone else 'Europe/Madrid' end
  )
  returning * into new_group;

  insert into public.group_members (group_id, user_id, role)
  values (new_group.id, request_user_id, 'admin');

  perform private.sync_group_seasons(new_group.id, now());

  return new_group;
end;
$$;

revoke all on function public.create_group(text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_group(text, text, text, text) to authenticated;

-- Admins only. The old code stops working at once; returns the new one.
create function public.regenerate_group_invite_code(target_group_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  new_code text;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  update public.groups
  set invite_code = default
  where id = target_group_id
    and id in (select private.user_admin_group_ids((select auth.uid())))
  returning invite_code into new_code;

  if new_code is null then
    raise exception 'Only group admins can change the invite code' using errcode = '42501';
  end if;

  return new_code;
end;
$$;

revoke all on function public.regenerate_group_invite_code(uuid) from public, anon, authenticated;
grant execute on function public.regenerate_group_invite_code(uuid) to authenticated;

-- ------------------------------------------------------------
-- Failed attempts
-- ------------------------------------------------------------

-- One row per wrong code. subject is 'user:<id>' for joins and
-- 'visitor:<ip>' for invite previews. Rows older than an hour are never read
-- again and are deleted as new failures come in.
create table private.invite_code_failures (
  subject text not null,
  failed_at timestamptz not null default now()
);

create index invite_code_failures_subject_idx
  on private.invite_code_failures (subject, failed_at);
create index invite_code_failures_failed_at_idx
  on private.invite_code_failures (failed_at);

alter table private.invite_code_failures enable row level security;
revoke all on table private.invite_code_failures from public, anon, authenticated;

-- Refuses (PT429) once the subject has 10 failures in the last hour. Takes a
-- per-subject lock first, so concurrent tries can't all slip under the limit.
create function private.check_invite_attempts(subject text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('invite_code_failures:' || subject, 0));

  -- Is there a 10th failure within the hour? Reads at most 10 index entries.
  if exists (
    select 1
    from private.invite_code_failures as failure
    where failure.subject = check_invite_attempts.subject
      and failure.failed_at > now() - interval '1 hour'
    offset 9
  ) then
    raise sqlstate 'PT429' using
      message = 'Too many invite code attempts',
      hint = 'Try again later';
  end if;
end;
$$;

create function private.record_invite_failure(subject text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from private.invite_code_failures where failed_at <= now() - interval '1 hour';
  insert into private.invite_code_failures (subject) values (record_invite_failure.subject);
$$;

revoke all on function private.check_invite_attempts(text) from public, anon, authenticated;
revoke all on function private.record_invite_failure(text) from public, anon, authenticated;

-- ------------------------------------------------------------
-- Joining
-- ------------------------------------------------------------

-- An unknown code used to raise, which rolled back anything recorded about it.
-- It now returns null (and commits the failure). The return type is jsonb so
-- that null reaches clients as JSON null: a null composite would arrive as an
-- object of nulls, which installed apps would read as a joined group. A found
-- group has the same JSON shape as before.
drop function public.join_group_by_code(text);

create function public.join_group_by_code(code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  attempt_subject text := 'user:' || request_user_id::text;
  found_group public.groups;
begin
  if request_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  perform private.check_invite_attempts(attempt_subject);

  select candidate_group.*
  into found_group
  from public.groups as candidate_group
  where candidate_group.invite_code = code;

  if not found then
    perform private.record_invite_failure(attempt_subject);
    return null;
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (found_group.id, request_user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return to_jsonb(found_group);
end;
$$;

revoke all on function public.join_group_by_code(text) from public, anon, authenticated;
grant execute on function public.join_group_by_code(text) to authenticated;

-- ------------------------------------------------------------
-- Invite preview
-- ------------------------------------------------------------

-- Signed-in callers (the iOS and Android app) are limited per account, as
-- when joining; `visitor` is ignored for them. Signed-out visitors go through
-- the web server, which calls with the service role and passes the visitor's
-- IP address as the Vercel edge saw it. The anon key can't call this, or a
-- direct caller could send any IP and dodge the limit.
drop function if exists public.get_group_invite_preview(text);

create function public.get_group_invite_preview(code text, visitor text default null)
returns table (name text, emoji text, member_count integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  attempt_subject text := case
    when request_user_id is not null then 'user:' || request_user_id::text
    else 'visitor:' || coalesce(nullif(btrim(visitor), ''), 'unknown')
  end;
  normalized_code text := upper(btrim(code));
begin
  perform private.check_invite_attempts(attempt_subject);

  return query
    select
      invited_group.name,
      invited_group.emoji,
      (
        select count(*)::integer
        from public.group_members as member
        where member.group_id = invited_group.id
      )
    from public.groups as invited_group
    where invited_group.invite_code = normalized_code
      -- Codes are short; refuse oversized input before it reaches the index.
      and length(code) <= 16;

  if not found then
    perform private.record_invite_failure(attempt_subject);
  end if;
end;
$$;

revoke all on function public.get_group_invite_preview(text, text) from public, anon, authenticated;
grant execute on function public.get_group_invite_preview(text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
